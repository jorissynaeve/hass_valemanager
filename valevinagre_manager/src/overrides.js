'use strict';

// Eigen correcties op de check-in-gegevens uit Smoobu (bv. een verkeerd ingevulde geboortedatum). Smoobu zelf wordt
// niet aangepast: de correctie geldt alleen in deze add-on en blijft staan als de check-in opnieuw wordt opgehaald.
//
// Opslag: { [boekingId]: { arrival?, departure?, guests: { [index]: { [veld in kleine letters]: waarde } } } }

const store = require('./store');

const BOOKING_KEYS = new Set(['arrival', 'departure']);

const get = (id) => store.overrides()[String(id)] || null;

// guest: index (0 = hoofdgast) of -1 voor aankomst/vertrek. -> true als er iets is opgeslagen
function set(id, guest, key, value) {
  const all = { ...store.overrides() };
  const cur = { guests: {}, ...(all[String(id)] || {}) };
  const k = String(key).toLowerCase();
  if (Number(guest) === -1) {
    if (!BOOKING_KEYS.has(k)) return false;
    cur[k] = String(value).trim();
  } else {
    cur.guests = { ...cur.guests, [guest]: { ...(cur.guests[guest] || {}), [k]: String(value).trim() } };
  }
  all[String(id)] = cur;
  store.saveOverrides(all);
  return true;
}

function reset(id) {
  const all = { ...store.overrides() };
  if (!all[String(id)]) return;
  delete all[String(id)];
  store.saveOverrides(all);
}

// Check-in-record met de correcties erin. record.edits = [{ guest, key, from, to }] voor weergave.
// Zonder correcties krijg je het record zelf terug.
function apply(id, record) {
  const ov = get(id);
  if (!ov || !record) return record;
  const edits = [];
  const out = { ...record };
  for (const k of BOOKING_KEYS) {
    if (ov[k]) { edits.push({ guest: -1, key: k, from: record[k] || '', to: ov[k] }); out[k] = ov[k]; }
  }
  out.guests = (record.guests || []).map((g, i) => {
    const fixes = ov.guests?.[i];
    if (!fixes) return g;
    const next = g.map(([k, v]) => {
      const lower = k.toLowerCase();
      if (!(lower in fixes)) return [k, v];
      edits.push({ guest: i, key: lower, from: v, to: fixes[lower] });
      return [k, fixes[lower]];
    });
    for (const [lower, v] of Object.entries(fixes)) {
      if (!g.some(([k]) => k.toLowerCase() === lower)) { next.push([lower.replace(/\b\w/g, (c) => c.toUpperCase()), v]); edits.push({ guest: i, key: lower, from: '', to: v }); }
    }
    return next;
  });
  out.edits = edits;
  return out;
}

module.exports = { get, set, reset, apply };
