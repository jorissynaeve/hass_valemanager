'use strict';

// Laadsessies uit Huisconfig (een andere add-on op dezelfde Home Assistant). Alleen lezen, zonder token:
// Huisconfig laat alleen aanvragen van het interne netwerk van HA toe (172.30.32.0/23).
//
// Een sessie kent geen boeking. De koppeling gaat via twee dingen:
//  - het huis dat de laadpaal startte (`by`): per accommodatie ingesteld (Huizen → koppeling), en
//  - het tijdvenster van het verblijf: inchecken tot uitchecken.

const store = require('./store');

const BASE = (process.env.CHARGE_URL || 'http://172.30.32.1:8099').replace(/\/+$/, '');
const FRESH_MS = 30_000;        // zo lang hergebruiken we een antwoord (publieke pagina's belasten Huisconfig/de Pi zo niet)
const STALE_MS = 10 * 60_000;   // is Huisconfig niet bereikbaar, dan mag een antwoord tot zo oud nog dienen
const MAX_SESSIONS = 500;       // Huisconfig geeft de laatste 500 sessies
const DEFAULT_CHECKIN = [15, 0];
const DEFAULT_CHECKOUT = [11, 0];

// ---------------------------------------------------------------- Huisconfig lezen
const cache = new Map(); // pad -> { at, data }
const inflight = new Map();

class ChargeUnavailable extends Error {}

async function fetchJson(pathname) {
  let res;
  try {
    res = await fetch(BASE + pathname, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  } catch (err) {
    throw new ChargeUnavailable(`Huisconfig niet bereikbaar: ${err.cause?.code || err.message}`);
  }
  if (res.status === 403) throw new ChargeUnavailable('Huisconfig weigert de aanvraag (403): die komt niet van het interne netwerk van Home Assistant.');
  if (!res.ok) throw new ChargeUnavailable(`Huisconfig gaf HTTP ${res.status}.`);
  try {
    return await res.json();
  } catch {
    throw new ChargeUnavailable('Huisconfig gaf geen geldige JSON.');
  }
}

async function load(pathname) {
  const hit = cache.get(pathname);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data;
  if (!inflight.has(pathname)) {
    inflight.set(pathname, fetchJson(pathname).then((data) => {
      cache.set(pathname, { at: Date.now(), data });
      return data;
    }).finally(() => inflight.delete(pathname)));
  }
  try {
    return await inflight.get(pathname);
  } catch (err) {
    if (hit && Date.now() - hit.at < STALE_MS) return hit.data;
    throw err;
  }
}

// De laadpalen en huizen (voor de keuzelijst in de beheerpagina).
async function directory() {
  const d = await load('/api/charge/directory');
  return { me: d.me || '', chargers: d.chargers || [], houses: d.houses || [] };
}

// ---------------------------------------------------------------- instellingen
// charge: { houses: { [apartmentId]: huis-id }, haUrls: { [apartmentId]: publiek adres van de Home Assistant van dat huis }, publicUrl }. Een accommodatie zonder sleutel is niet gekoppeld;
// let op: huis-id '' is geldig (= de installatie van Huisconfig zelf).
const config = () => {
  const c = store.settings().charge || {};
  return { houses: c.houses || {}, haUrls: c.haUrls || {}, publicUrl: c.publicUrl || '' };
};
const saveConfig = (c) => store.saveSettings({ ...store.settings(), charge: c });
const houseOf = (apartmentId) => {
  const { houses } = config();
  return Object.hasOwn(houses, String(apartmentId)) ? houses[String(apartmentId)] : null;
};

// Publiek adres van de Home Assistant van een huis (voor de beheerder): alleen http(s), zonder slash aan het eind. null = ongeldig.
function normalizeHaUrl(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
    return u.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// De accommodaties met een Home Assistant-adres, voor de tegels op Home.
const haLinks = (apartments) => {
  const { haUrls } = config();
  return apartments.filter((a) => haUrls[String(a.id)]).map((a) => ({ id: a.id, name: a.name, url: haUrls[String(a.id)] }));
};

// ---------------------------------------------------------------- tijdvenster van een verblijf
// Smoobu geeft 'check-in'/'check-out' als tekst (bv. "15:00"); we nemen het eerste uur:minuut dat erin staat.
function clock(text, fallback) {
  const m = /(\d{1,2})[:.](\d{2})/.exec(String(text || ''));
  return m && +m[1] <= 23 && +m[2] <= 59 ? [+m[1], +m[2]] : fallback;
}

// Unix-seconden, in de tijdzone van de server (Europe/Lisbon, ook in de container).
function stayWindow(b) {
  const at = (date, [h, m]) => {
    const [y, mo, d] = date.split('-').map(Number);
    return new Date(y, mo - 1, d, h, m).getTime() / 1000;
  };
  return {
    start: at(b.arrival, clock(b.checkIn, DEFAULT_CHECKIN)),
    end: at(b.departure, clock(b.checkOut, DEFAULT_CHECKOUT)),
  };
}

// ---------------------------------------------------------------- sessies van één boeking
// Geeft alleen terug wat de gast mag zien (geen namen van huizen, geen badges).
async function forBooking(booking) {
  const win = stayWindow(booking);
  const house = houseOf(booking.apartmentId);
  if (house === null) return { linked: false, window: win, sessions: [], active: [], totals: null, truncated: false };

  const d = await load('/api/charge/sessions');
  const mine = (s) => String(s.by ?? '') === house && s.start >= win.start && s.start <= win.end;
  const all = d.sessions || [];

  const sessions = all
    .filter((s) => mine(s) && s.reason !== 'niet gestart')
    .map((s) => ({ start: s.start, end: s.end, seconds: s.seconds, kwh: s.kwh, tariff: s.tariff, cost: s.cost }))
    .sort((a, b) => a.start - b.start);
  const active = (d.active || []).filter(mine).map((s) => ({ start: s.start }));

  const round2 = (n) => Math.round(n * 100) / 100;
  const totals = {
    kwh: round2(sessions.reduce((n, s) => n + (s.kwh ?? 0), 0)),
    cost: round2(sessions.reduce((n, s) => n + (s.cost ?? 0), 0)),
    seconds: sessions.reduce((n, s) => n + (s.seconds || 0), 0),
    unknown: sessions.filter((s) => s.kwh == null).length, // de laadpaal meldde geen kWh
  };
  // Huisconfig bewaart maar de laatste 500: begint het verblijf vóór de oudste sessie van een volle lijst, dan kan er iets ontbreken.
  const truncated = all.length >= MAX_SESSIONS && win.start < all[0].start;
  return { linked: true, window: win, sessions, active, totals, truncated };
}

// Link om aan de gast te geven; leeg als het publieke adres nog niet is ingesteld.
const publicLink = (bookingId) => {
  const { publicUrl } = config();
  return publicUrl ? `${publicUrl}/${encodeURIComponent(bookingId)}/charging` : '';
};

module.exports = { ChargeUnavailable, BASE, directory, config, saveConfig, houseOf, normalizeHaUrl, haLinks, stayWindow, forBooking, publicLink };
