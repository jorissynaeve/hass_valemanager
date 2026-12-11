'use strict';

// Gastenportaal: de gastgids (wifi, huisregels, …) en de toegang tot het portaal.
//
// Toegang: dezelfde vorm als de gastenapp van Smoobu, `/?token=<token>&bookingId=<id>`. Het token is dat uit de `guest-app-url`
// die Smoobu bij elke boeking geeft; zo kan een link van Smoobu later gewoon van host wisselen. Alleen het boekingsnummer
// volstaat niet (dat is te raden): zonder token blijft alleen de laadpagina bereikbaar.
//
// Inhoud: de Smoobu-API geeft de gastgids niet vrij, dus staat die hier (data/portal.json, niet in de repo):
// secties met titel en tekst, per accommodatie of voor alle, met optionele vertalingen.

const crypto = require('node:crypto');
const store = require('./store');
const charge = require('./charge');

const MAX_SECTIONS = 100;
const LIMITS = { title: 80, body: 20_000 };
const TRANSLATION_LANGS = ['en', 'nl', 'fr', 'de'];

// ---------------------------------------------------------------- toegang
const TOKEN_RE = /^[A-Za-z0-9]{6,64}$/;

// Geldige gastenapp-link van Smoobu (https, een smoobu.com-host), anders ''.
function smoobuUrl(booking) {
  try {
    const u = new URL(booking.guestAppUrl);
    return u.protocol === 'https:' && /(^|\.)smoobu\.com$/.test(u.hostname) ? u.toString() : '';
  } catch {
    return '';
  }
}

function tokenOf(booking) {
  try {
    const t = new URL(booking.guestAppUrl).searchParams.get('token') || '';
    return TOKEN_RE.test(t) ? t : '';
  } catch {
    return '';
  }
}

// Constante-tijdvergelijking (van de hashes, zodat de lengte er niet toe doet).
function verify(booking, token) {
  const expected = tokenOf(booking);
  if (!expected || typeof token !== 'string') return false;
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(expected), h(token));
}

const path = (booking) => {
  const t = tokenOf(booking);
  return t ? `/?token=${encodeURIComponent(t)}&bookingId=${encodeURIComponent(booking.id)}` : '';
};

// Volledige link voor de gast; leeg als er geen token is of het publieke adres nog niet is ingesteld.
function link(booking) {
  const p = path(booking);
  const base = charge.config().publicUrl;
  return p && base ? base + p : '';
}

// ---------------------------------------------------------------- secties
const sections = () => store.portal().sections || [];
const find = (id) => sections().find((s) => s.id === id) || null;

// Zichtbaar voor een accommodatie: geen keuze = alle accommodaties.
const appliesTo = (section, apartmentId) => !section.apartments?.length || section.apartments.includes(String(apartmentId));
const visibleFor = (booking) => sections().filter((s) => appliesTo(s, booking.apartmentId));

// Titel en tekst in de taal van de gast; wat niet vertaald is valt terug op de standaardtekst.
function localize(section, lang) {
  const tr = section.tr?.[lang] || {};
  return { id: section.id, title: tr.title || section.title, body: tr.body || section.body };
}

function save(input) {
  const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
  const title = clean(input.title, LIMITS.title);
  if (!title) return { error: 'Geef de sectie een titel.' };
  const known = new Set(store.bookingCache().apartments.map((a) => String(a.id)));
  const next = {
    id: input.id || crypto.randomBytes(4).toString('hex'),
    title,
    body: clean(input.body, LIMITS.body),
    apartments: [...new Set([].concat(input.apartments || []).map(String))].filter((a) => known.has(a)),
    tr: {},
  };
  for (const lang of TRANSLATION_LANGS) {
    const t = { title: clean(input.tr?.[lang]?.title, LIMITS.title), body: clean(input.tr?.[lang]?.body, LIMITS.body) };
    if (t.title || t.body) next.tr[lang] = t;
  }
  const list = [...sections()];
  const i = list.findIndex((s) => s.id === next.id);
  if (i >= 0) list[i] = next;
  else if (list.length >= MAX_SECTIONS) return { error: `Maximaal ${MAX_SECTIONS} secties.` };
  else list.push(next);
  store.savePortal({ sections: list });
  return { section: next };
}

function remove(id) {
  store.savePortal({ sections: sections().filter((s) => s.id !== id) });
}

function move(id, dir) {
  const list = [...sections()];
  const i = list.findIndex((s) => s.id === id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  store.savePortal({ sections: list });
}

// ---------------------------------------------------------------- tekst
// {guest} {name} {arrival} {departure} {checkin} {checkout} {apartment} {id}: ingevuld per boeking. Onbekende blijven staan.
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

// 'vanaf 15:00' / '15.00' -> '15:00'; alles wat geen tijdstip is: ''.
function clockText(text) {
  const m = /(\d{1,2})[:.](\d{2})\s*([ap])?\.?m?/i.exec(String(text || ''));
  if (!m || +m[2] > 59) return '';
  let h = +m[1];
  if (m[3]) { // 12-uursklok: 3:00 PM -> 15:00, 12:00 AM -> 00:00
    if (h < 1 || h > 12) return '';
    h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  }
  return h <= 23 ? `${String(h).padStart(2, '0')}:${m[2]}` : '';
}

function variables(booking, fmt) {
  return {
    guest: firstName(booking.guestName), name: booking.guestName || '', apartment: booking.apartment || '', id: booking.id,
    arrival: fmt.date(booking.arrival), departure: fmt.date(booking.departure),
    checkin: clockText(booking.checkIn), checkout: clockText(booking.checkOut),
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Webadressen en e-mailadressen worden links; al het andere blijft platte (ge-escapete) tekst.
const LINK_RE = /(https?:\/\/[^\s<>"']+)|([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
function inline(text) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    out += esc(text.slice(last, m.index));
    const raw = m[0];
    const trail = /[.,;:!?)]+$/.exec(raw)?.[0] || '';
    const target = trail ? raw.slice(0, -trail.length) : raw;
    out += m[1]
      ? `<a href="${esc(target)}" target="_blank" rel="noopener noreferrer">${esc(target)}</a>`
      : `<a href="mailto:${esc(target)}">${esc(target)}</a>`;
    out += esc(trail);
    last = m.index + raw.length;
  }
  return out + esc(text.slice(last));
}

// Eenvoudige opmaak: lege regel = nieuwe alinea, '- ' = opsomming, '# ' = tussenkopje, regeleinde blijft staan.
function renderBody(body, vars = {}) {
  const text = String(body || '').replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(vars, k) ? vars[k] : all));
  const html = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      if (/^#{1,3}\s+/.test(line)) {
        html.push(`<h3>${inline(line.replace(/^#{1,3}\s+/, ''))}</h3>`);
        i += 1;
      } else if (/^[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) { items.push(`<li>${inline(lines[i].trim().replace(/^[-*]\s+/, ''))}</li>`); i += 1; }
        html.push(`<ul>${items.join('')}</ul>`);
      } else {
        const para = [];
        while (i < lines.length && !/^(#{1,3}\s+|[-*]\s+)/.test(lines[i].trim())) { para.push(inline(lines[i].trim())); i += 1; }
        html.push(`<p>${para.join('<br>')}</p>`);
      }
    }
  }
  return html.join('\n');
}

module.exports = {
  TRANSLATION_LANGS, LIMITS,
  smoobuUrl, tokenOf, verify, path, link,
  sections, find, visibleFor, localize, save, remove, move,
  firstName, clockText, variables, renderBody,
};
