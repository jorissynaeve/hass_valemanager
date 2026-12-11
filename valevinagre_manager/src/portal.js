'use strict';

// Gastenportaal: de gastgids (wifi, huisregels, …) en de toegang tot het portaal.
//
// Toegang: `/?token=<token>&bookingId=<id>` (dezelfde vorm als de gastenapp van Smoobu). Twee tokens zijn geldig:
//  - het eigen token van de add-on (HMAC van het boekingsnummer met een geheim uit de instellingen): altijd beschikbaar, en
//  - het token uit de `guest-app-url` van Smoobu, zodat een link van Smoobu later gewoon van host kan wisselen.
// Met alleen het boekingsnummer (`/<id>`, bv. in een mailing) vraagt de add-on achternaam en aankomstdatum van de boeking;
// bij een match gaat de gast door naar de link met eigen token.
//
// Inhoud: de Smoobu-API geeft de gastgids niet vrij, dus staat die hier (data/portal.json, niet in de repo):
// secties met titel en tekst, per accommodatie of voor alle, met optionele vertalingen.

const crypto = require('node:crypto');
const store = require('./store');
const charge = require('./charge');
const dates = require('./dates');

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

function smoobuToken(booking) {
  try {
    // Smoobu geeft de link in twee vormen: ?token=…&bookingId=… en de korte ?t=…&b=…
    const q = new URL(booking.guestAppUrl).searchParams;
    const t = q.get('token') || q.get('t') || '';
    return TOKEN_RE.test(t) ? t : '';
  } catch {
    return '';
  }
}

// Geheim voor de eigen tokens: één keer aangemaakt en bewaard in de instellingen (wordt mee geback-upt met de add-on).
function secret() {
  const current = store.settings().portalSecret;
  if (current) return current;
  const portalSecret = crypto.randomBytes(32).toString('hex');
  store.saveSettings({ ...store.settings(), portalSecret });
  return portalSecret;
}

// Eigen token van een boeking: vast, niet te raden zonder het geheim.
const tokenOf = (booking) => crypto.createHmac('sha256', secret()).update(`portal:${booking.id}`).digest('hex').slice(0, 32);

// Constante-tijdvergelijking (van de hashes, zodat de lengte er niet toe doet).
function verify(booking, token) {
  if (typeof token !== 'string' || !token) return false;
  const h = (v) => crypto.createHash('sha256').update(v).digest();
  const given = h(token);
  const valid = [tokenOf(booking), smoobuToken(booking)].filter(Boolean);
  return valid.map((v) => crypto.timingSafeEqual(h(v), given)).some(Boolean);
}

const path = (booking) => `/?token=${encodeURIComponent(tokenOf(booking))}&bookingId=${encodeURIComponent(booking.id)}`;

// Volledige links voor de gast; leeg als het publieke adres nog niet is ingesteld.
const baseUrl = () => charge.config().publicUrl;
const link = (booking) => (baseUrl() ? baseUrl() + path(booking) : '');
// Korte link voor een mailing: alleen het boekingsnummer; de gast bevestigt met achternaam en aankomstdatum.
const shortLink = (booking) => (baseUrl() ? `${baseUrl()}/${encodeURIComponent(booking.id)}` : '');

// ---------------------------------------------------------------- toegangscontrole met achternaam + aankomstdatum
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Klopt de achternaam? 'Smith' en 'van der Berg' passen bij 'John Smith' / 'Jan van der Berg': elk staartstuk van de naam (ook de hele
// naam, voor kanalen die maar één woord doorgeven) telt. Te korte invoer wordt geweigerd.
function nameMatches(guestName, input) {
  const given = plain(input);
  if (given.length < 2) return false;
  const words = plain(guestName).split(' ').filter(Boolean);
  return words.some((_, i) => words.slice(i).join(' ') === given);
}

// 2026-12-29, 29-12-2026, 29/12/2026 of 29.12.2026 -> '2026-12-29' (anders ''). Ook met jaartal van twee cijfers (29.12.26 = 2026),
// zoals Smoobu's placeholder [arrivalDate] dat in sommige weergaven geeft.
function parseDate(input) {
  const t = String(input || '').trim();
  let y; let m; let d;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) [, y, m, d] = r;
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t))) { [, d, m, y] = r; if (y.length === 2) y = `20${y}`; }
  else return '';
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return dates.isValidDate(iso) ? iso : '';
}

const credentialsMatch = (booking, lastName, arrival) => nameMatches(booking.guestName, lastName) && parseDate(arrival) === booking.arrival;

// ---------------------------------------------------------------- secties
const sections = () => store.portal().sections || [];
const find = (id) => sections().find((s) => s.id === id) || null;

// Zichtbaar voor een accommodatie: geen keuze = alle accommodaties.
const appliesTo = (section, apartmentId) => !section.apartments?.length || section.apartments.includes(String(apartmentId));
const visibleFor = (booking) => sections().filter((s) => appliesTo(s, booking.apartmentId));

// Titel en tekst in de taal van de gast; wat niet vertaald is valt terug op de standaardtekst.
function localize(section, lang) {
  const tr = section.tr?.[lang] || {};
  return { id: section.id, title: tr.title || section.title, body: tr.body || section.body, wifi: section.wifi || null };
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
  // Optionele WiFi-QR: netwerknaam (+ wachtwoord, tenzij het netwerk open is). Zonder netwerknaam geen QR.
  const ssid = String(input.wifi?.ssid ?? '').trim().slice(0, 32);
  if (ssid) {
    const security = ['WPA', 'WEP', 'nopass'].includes(input.wifi?.security) ? input.wifi.security : 'WPA';
    const password = security === 'nopass' ? '' : String(input.wifi?.password ?? '').slice(0, 63);
    if (security !== 'nopass' && !password) return { error: 'Vul bij de WiFi-QR ook het wachtwoord in (of kies “Open netwerk”).' };
    next.wifi = { ssid, password, security };
  }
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
  smoobuToken,
  TRANSLATION_LANGS, LIMITS,
  smoobuUrl, tokenOf, verify, path, link, shortLink, nameMatches, parseDate, credentialsMatch,
  sections, find, visibleFor, localize, save, remove, move,
  firstName, clockText, variables, renderBody,
};
