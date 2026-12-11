'use strict';

// Eenvoudige JSON-opslag in het data-volume (/data in de add-on). Alles wat hier staat is een cache van Smoobu,
// behalve de instellingen en 'sent' (wat naar SIBA doorgestuurd is): die staan nergens anders.
// Schrijven gebeurt atomair (tijdelijk bestand + rename).

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const memory = new Map();

function load(name, fallback) {
  if (memory.has(name)) return memory.get(name);
  let value = fallback;
  try { value = JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${name}.json`), 'utf8')); } catch { /* nog niet aanwezig */ }
  memory.set(name, value);
  return value;
}

// Bestanden die NIET uit Smoobu terug te halen zijn: bij elke wijziging bewaren we de vorige versie als .bak.json.
const IRREPLACEABLE = new Set(['sent', 'settings', 'overrides', 'portal']);

function save(name, value) {
  memory.set(name, value);
  const file = path.join(DATA_DIR, `${name}.json`);
  const tmp = `${file}.tmp`;
  if (IRREPLACEABLE.has(name) && fs.existsSync(file)) fs.copyFileSync(file, path.join(DATA_DIR, `${name}.bak.json`));
  fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = {
  DATA_DIR,
  PROFILE_DIR: path.join(DATA_DIR, 'chrome-profile'),

  // { apiKey, apiSecret }
  settings: () => load('settings', {}),
  saveSettings: (v) => save('settings', v),

  // { fetchedAt, error, apartments: [{id,name}], bookings: [...] }
  bookingCache: () => load('bookings', { fetchedAt: null, error: null, apartments: [], bookings: [] }),
  saveBookingCache: (v) => save('bookings', v),

  // { [bookingId]: { status: 'ok'|'empty'|'nolink', fetchedAt, arrival, departure, guests: [[[key,value],...],...], raw, error } }
  checkins: () => load('checkins', {}),
  saveCheckins: (v) => save('checkins', v),

  // { [bookingId]: { state: 'sent'|'skipped', at, source } }: wat naar SIBA doorgestuurd is
  sent: () => load('sent', {}),
  saveSent: (v) => save('sent', v),

  // { [bookingId]: { at } }: boekingen die klaarstaan om naar SIBA door te sturen
  queue: () => load('queue', {}),
  saveQueue: (v) => save('queue', v),

  // { [bookingId]: { arrival?, departure?, guests: { [index]: { [veld]: waarde } } } }: eigen correcties op check-ingegevens
  overrides: () => load('overrides', {}),
  saveOverrides: (v) => save('overrides', v),

  // [{ id, name, at, env, status, message, errors, raw, xml }]: wat er naar SIBA verstuurd is en wat SIBA antwoordde (nieuwste eerst)
  sendLog: () => load('sendlog', []),
  saveSendLog: (v) => save('sendlog', v),

  // { sections: [{ id, title, body, apartments: [id], tr: { [taal]: { title, body } } }] }: inhoud van de gastgids op het gastenportaal
  portal: () => load('portal', { sections: [] }),
  savePortal: (v) => save('portal', v),

  // Smoobu-cookies uit de login (inclusief sessiecookies): geheim, net als de instellingen
  cookies: () => load('cookies', []),
  saveCookies: (v) => save('cookies', v),

  // { status: 'unknown'|'ok'|'expired'|'error', checkedAt, message, lastRefreshAt }
  web: () => load('web', { status: 'unknown', checkedAt: null, message: '', lastRefreshAt: null }),
  saveWeb: (v) => save('web', v),
};
