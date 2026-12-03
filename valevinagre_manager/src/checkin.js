'use strict';

// Check-in-gegevens uit Smoobu ("download-text" van de online check-in). Formaat (zie siba-sync/builder.py):
//   Arrival: 12.12.2026
//   Departure: 15.12.2026
//   First Name: ...   <- elke gast begint met 'First Name:'
//   Last Name: ...
// We bewaren alle velden in de volgorde van Smoobu; de SIBA-velden krijgen een vaste Nederlandse naam.

const SIBA_FIELDS = [
  ['first name', 'Voornaam'],
  ['last name', 'Achternaam'],
  ['nationality', 'Nationaliteit'],
  ['date of birth', 'Geboortedatum'],
  ['document type', 'Documenttype'],
  ['document number', 'Documentnummer'],
  ['country', 'Land (document en verblijf)'],
  ['city', 'Plaats van verblijf'],
];
const SIBA_KEYS = new Set(SIBA_FIELDS.map(([k]) => k));

const EXTRA_LABELS = {
  gender: 'Geslacht', 'place of birth': 'Geboorteplaats', occupation: 'Beroep', street: 'Straat', 'zip code': 'Postcode',
  zip: 'Postcode', postcode: 'Postcode', region: 'Regio', state: 'Regio', 'document issue date': 'Document afgegeven op',
  'document issued': 'Document afgegeven op', 'document expiry date': 'Document geldig tot', 'purpose of visit': 'Reden van bezoek',
  email: 'E-mail', phone: 'Telefoon',
};

// -> { arrival, departure, guests: [[[key, value], ...], ...] }   (guests leeg = nog niet ingevuld)
function parseCheckin(text) {
  const top = (label) => (new RegExp(`^${label}:\\s*(.+)$`, 'im').exec(text) || [])[1]?.trim() || '';
  const blocks = String(text || '').split(/(?=^First Name:)/im).slice(1);
  const guests = blocks.map((block) => block.split(/\r?\n/)
    .map((line) => { const i = line.indexOf(':'); return i < 0 ? null : [line.slice(0, i).trim(), line.slice(i + 1).trim()]; })
    .filter((kv) => kv && kv[0]));
  return { arrival: top('Arrival'), departure: top('Departure'), guests };
}

const field = (guest, key) => (guest.find(([k]) => k.toLowerCase() === key)?.[1] || '').trim();

const missingSiba = (guest) => SIBA_FIELDS.filter(([k]) => !field(guest, k)).map(([, label]) => label);

// Gast voor weergave: eerst de SIBA-velden, daarna de rest.
function describeGuest(guest) {
  const siba = SIBA_FIELDS.map(([k, label]) => ({ key: k, label, value: field(guest, k) }));
  const other = guest
    .filter(([k]) => !SIBA_KEYS.has(k.toLowerCase()))
    .map(([k, v]) => ({ key: k.toLowerCase(), label: EXTRA_LABELS[k.toLowerCase()] || k, value: v }));
  return { siba, other, missing: missingSiba(guest), name: [field(guest, 'first name'), field(guest, 'last name')].filter(Boolean).join(' ') };
}

// Samenvatting voor lijsten: { state: 'ok'|'partial'|'empty'|'nolink'|'unknown', guests, complete }
function summarize(record) {
  if (!record) return { state: 'unknown', guests: 0, complete: 0 };
  if (record.status === 'nolink') return { state: 'nolink', guests: 0, complete: 0 };
  const guests = record.guests || [];
  if (!guests.length) return { state: 'empty', guests: 0, complete: 0 };
  const complete = guests.filter((g) => missingSiba(g).length === 0).length;
  return { state: complete === guests.length ? 'ok' : 'partial', guests: guests.length, complete };
}

module.exports = { parseCheckin, describeGuest, summarize, SIBA_FIELDS };
