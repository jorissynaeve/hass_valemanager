'use strict';

// Bijhouden welke boekingen naar SIBA doorgestuurd zijn. Dit staat alleen in de add-on (/data/sent.json); de oude
// plugin-server is niet meer nodig. De add-on verstuurt zelf nog niets: dit is administratie.
//
// Per boeking: { state: 'sent' | 'skipped', at: ISO-tijd, source: 'handmatig' | 'import' }
// Geen record = nog niet doorgestuurd. 'skipped' = niet nodig (bv. eigenaar, test, te oud).

const store = require('./store');

const STATES = new Set(['sent', 'skipped']);

const get = (id) => store.sent()[String(id)] || null;

function mark(id, state, source = 'handmatig') {
  const all = { ...store.sent() };
  if (state === 'clear') delete all[String(id)];
  else if (STATES.has(state)) all[String(id)] = { state, at: new Date().toISOString(), source };
  else throw new Error(`Onbekende status: ${state}`);
  store.saveSent(all);
  if (state !== 'clear') dequeue([id]); // doorgestuurd of overgeslagen: hoort niet meer in de wachtrij
}

function dequeue(ids) {
  const q = { ...store.queue() };
  let changed = false;
  for (const id of ids) if (q[String(id)]) { delete q[String(id)]; changed = true; }
  if (changed) store.saveQueue(q);
}

// Nieuwe id's als 'sent' toevoegen; bestaande markeringen (ook handmatige 'skipped') blijven staan.
function addSent(ids, source) {
  const all = { ...store.sent() };
  let added = 0;
  for (const raw of ids) {
    const id = String(raw).trim();
    if (!/^[0-9]+$/.test(id) || all[id]) continue;
    all[id] = { state: 'sent', at: null, source }; // tijdstip van het doorsturen is bij een import niet bekend
    added += 1;
  }
  if (added) { store.saveSent(all); dequeue(ids); }
  return added;
}

// Markeringen uit een back-up terugzetten ({ id: { state, at, source } }). Bestaande markeringen blijven ongewijzigd.
function restore(entries) {
  const all = { ...store.sent() };
  let added = 0;
  const ids = [];
  for (const [id, e] of Object.entries(entries || {})) {
    if (!/^[0-9]+$/.test(id) || all[id] || !e || !STATES.has(e.state)) continue;
    all[id] = { state: e.state, at: typeof e.at === 'string' ? e.at : null, source: typeof e.source === 'string' ? e.source : 'back-up' };
    ids.push(id);
    added += 1;
  }
  if (added) { store.saveSent(all); dequeue(ids); }
  return added;
}

// Tekst met id's (JSON-lijst, of gescheiden door spaties/komma's/regels) -> lijst
const parseIds = (text) => String(text || '').match(/[0-9]+/g) || [];

module.exports = { get, mark, addSent, restore, parseIds };
