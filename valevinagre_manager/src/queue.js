'use strict';

// Wachtrij voor SIBA: boekingen waarvan het check-in compleet is, klaargezet om in één keer door te sturen.
// Het doorsturen zelf bestaat nog niet; de wachtrij bewaart alleen de selectie (/data/queue.json) en laat
// per boeking zien of de conversie naar het SIBA-bestand lukt.
//
// Opslag: { [boekingId]: { at: ISO-tijd } }

const store = require('./store');
const bookings = require('./bookings');
const { convert } = require('./siba/builder');

const has = (id) => !!store.queue()[String(id)];
const count = () => Object.keys(store.queue()).length;

// Mag deze boeking in de wachtrij? -> '' of de reden waarom niet
function reason(b) {
  if (!b) return 'Boeking niet gevonden';
  if (b.siba?.state === 'sent') return 'is al doorgestuurd';
  if (b.siba?.state === 'skipped') return 'is overgeslagen';
  if (b.checkin.state !== 'ok') return 'check-in is nog niet compleet';
  const c = convert(b, b.checkinRecord);
  if (!c.ok) return `kan niet naar SIBA-formaat: ${c.error}`;
  return '';
}

// ids -> { added, skipped: [{ id, name, why }] }
function add(ids) {
  const q = { ...store.queue() };
  const out = { added: 0, skipped: [] };
  for (const raw of ids) {
    const id = String(raw);
    const b = bookings.find(id);
    if (q[id]) continue;
    const why = reason(b);
    if (why) { out.skipped.push({ id, name: b?.guestName || id, why }); continue; }
    q[id] = { at: new Date().toISOString() };
    out.added += 1;
  }
  if (out.added) store.saveQueue(q);
  return out;
}

function remove(id) {
  const q = { ...store.queue() };
  if (!q[String(id)]) return;
  delete q[String(id)];
  store.saveQueue(q);
}

function clear() { store.saveQueue({}); }

// Wachtrij met boekingen en conversie-uitkomst, op aankomstdatum.
function list() {
  const q = store.queue();
  const rows = [];
  for (const id of Object.keys(q)) {
    const b = bookings.find(id);
    if (!b) { rows.push({ id, queuedAt: q[id].at, booking: null, conversion: { ok: false, error: 'Boeking staat niet meer in de opgehaalde Smoobu-boekingen', warnings: [], xml: '' } }); continue; }
    rows.push({ id, queuedAt: q[id].at, booking: b, conversion: convert(b, b.checkinRecord) });
  }
  return rows.sort((a, b) => (a.booking?.arrival || '').localeCompare(b.booking?.arrival || ''));
}

module.exports = { has, count, reason, add, remove, clear, list };
