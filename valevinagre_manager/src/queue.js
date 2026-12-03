'use strict';

// Wachtrij voor SIBA: boekingen waarvan het check-in compleet is, klaargezet om in één keer door te sturen.
// Het doorsturen zelf bestaat nog niet; de wachtrij bewaart alleen de selectie (/data/queue.json) en laat
// per boeking zien of de conversie naar het SIBA-bestand lukt.
//
// Opslag: { [boekingId]: { at: ISO-tijd } }

const store = require('./store');
const bookings = require('./bookings');
const { convert } = require('./siba/builder');
const { interpret } = require('./siba/errors');

const has = (id) => !!store.queue()[String(id)];
const count = () => Object.keys(store.queue()).length;

// Mag deze boeking in de wachtrij? -> null of { kind, message, value }
// kind: notfound | sent | skipped | incomplete | missing | date | country | doctype  (bepaalt welke oplossing we tonen)
function problem(b) {
  if (!b) return { kind: 'notfound', message: 'Boeking niet gevonden', value: '', meta: {} };
  if (b.siba?.state === 'sent') return { kind: 'sent', message: 'Is al als doorgestuurd gemarkeerd', value: '', meta: {} };
  if (b.siba?.state === 'skipped') return { kind: 'skipped', message: 'Is als overgeslagen gemarkeerd', value: '', meta: {} };
  // Gedeeltelijk ingevuld: de conversie zegt precies wat ontbreekt, zodat je dat kunt aanvullen
  if (!['ok', 'partial'].includes(b.checkin.state)) return { kind: 'incomplete', message: 'Het check-in is nog niet (of niet via Smoobu) ingevuld', value: '', meta: {} };
  const c = convert(b, b.checkinRecord);
  return c.ok ? null : { kind: c.problem.kind, message: c.error, value: c.problem.value, meta: c.problem.meta || {} };
}

// ids -> { added: [{ id, name }], failed: [{ id, name, kind, message, value }] }
function add(ids) {
  const q = { ...store.queue() };
  const out = { added: [], failed: [], already: [] };
  for (const raw of ids) {
    const id = String(raw);
    const b = bookings.find(id);
    const name = b?.guestName || `Boeking ${id}`;
    if (q[id]) { out.already.push({ id, name }); continue; }
    const p = problem(b);
    if (p) { out.failed.push({ id, name, ...p }); continue; }
    q[id] = { at: new Date().toISOString() };
    out.added.push({ id, name });
  }
  if (out.added.length) store.saveQueue(q);
  return out;
}

// Een wachtrij-regel bijwerken (status van het versturen)
function patch(id, fields) {
  const q = { ...store.queue() };
  if (!q[String(id)]) return;
  const next = { ...q[String(id)], ...fields };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  q[String(id)] = next;
  store.saveQueue(q);
}

// Na een oplossing: een afgewezen of niet-verstuurde boeking weer klaarzetten (de melding van SIBA is dan achterhaald)
function reopen(id) {
  const e = store.queue()[String(id)];
  if (e && ['rejected', 'failed'].includes(e.status)) patch(id, { status: undefined, message: '', errors: undefined });
}

// Afgewezen boekingen waarvan een SIBA-fout (kind country/doctype) over deze waarde ging -> ids
function rejectedWith(kind, value) {
  return list().filter((r) => (r.sibaProblems || []).some((p) => p.kind === kind && sameValueFn(p.value, value))).map((r) => r.id);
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
    if (!b) { rows.push({ id, queuedAt: q[id].at, entry: q[id], booking: null, conversion: { ok: false, error: 'Boeking staat niet meer in de opgehaalde Smoobu-boekingen', warnings: [], xml: '', problem: { kind: 'notfound', value: '' } }, sibaProblems: [] }); continue; }
    // Door SIBA afgewezen: de foutcodes herkennen, met een oplossing waar dat kan
    const sibaProblems = q[id].status === 'rejected' ? interpret(q[id].errors, b.checkinRecord) : [];
    rows.push({ id, queuedAt: q[id].at, entry: q[id], booking: b, conversion: convert(b, b.checkinRecord), sibaProblems });
  }
  return rows.sort((a, b) => (a.booking?.arrival || '').localeCompare(b.booking?.arrival || ''));
}

// Dezelfde fout bij meerdere boekingen die je in één keer kunt oplossen: een onbekend land/nationaliteit of
// documenttype (de vertaling geldt voor alle boekingen). items: [{ id, name, kind, value, message }]
const GROUPABLE = new Set(['country', 'doctype']);
const sameValueFn = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function group(items) {
  const groups = [];
  const rest = [];
  for (const it of items) {
    if (!GROUPABLE.has(it.kind)) { rest.push(it); continue; }
    let g = groups.find((x) => x.kind === it.kind && sameValue(x.value, it.value));
    if (!g) { g = { kind: it.kind, value: it.value, items: [] }; groups.push(g); }
    g.items.push(it);
  }
  return { groups, rest };
}

const sameValue = sameValueFn;

module.exports = { has, count, problem, add, remove, patch, reopen, rejectedWith, clear, list, group, sameValue, GROUPABLE };
