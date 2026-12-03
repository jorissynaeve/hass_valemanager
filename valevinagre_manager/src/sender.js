'use strict';

// Wachtrij doorsturen naar SIBA: per boeking één bestand (zo kan een fout in één boeking de andere niet blokkeren: SIBA
// weigert een bestand met een foute regel helemaal). Een boeking wordt pas als 'doorgestuurd' gemarkeerd als SIBA "0" antwoordt.
//
// Veiligheid tegen dubbel versturen (dat kun je bij SIBA alleen per e-mail laten corrigeren):
//  - er loopt maar één verzending tegelijk;
//  - vóór de aanroep krijgt de wachtrij-regel de status 'sending'; stopt de add-on halverwege, dan wordt die bij het opstarten
//    'uncertain' en wordt niet automatisch opnieuw verstuurd;
//  - bij een time-out of afgebroken verbinding ('uncertain') gaat de batch niet door en wordt die boeking niet opnieuw geprobeerd
//    zonder dat jij het bevestigt;
//  - in de testomgeving wordt niets als doorgestuurd gemarkeerd.

const store = require('./store');
const queue = require('./queue');
const sent = require('./sent');
const bookings = require('./bookings');
const client = require('./siba/client');
const { convert } = require('./siba/builder');
const config = require('./siba/config');

const LOG_MAX = 300;

const job = { running: false, total: 0, done: 0, ok: 0, problems: 0, stopped: '', message: '', startedAt: null, finishedAt: null, env: 'production', results: [] };

function log(entry) {
  store.saveSendLog([entry, ...store.sendLog()].slice(0, LOG_MAX));
}

// Welke boekingen uit de wachtrij komen in aanmerking om nu verstuurd te worden?
function eligible(onlyIds = null) {
  const rows = queue.list().filter((r) => r.conversion.ok && r.booking && !['sending', 'uncertain'].includes(r.entry?.status));
  return onlyIds ? rows.filter((r) => onlyIds.includes(r.id)) : rows;
}

// Na een herstart: wat 'sending' was, is onzeker (we weten niet of SIBA het bestand kreeg)
function recover() {
  const q = { ...store.queue() };
  let changed = false;
  for (const [id, e] of Object.entries(q)) {
    if (e.status === 'sending') { q[id] = { ...e, status: 'uncertain', message: 'De add-on stopte tijdens het versturen: controleer bij SIBA (Consulta de Ofícios Emitidos) of dit bestand is aangekomen.' }; changed = true; }
  }
  if (changed) store.saveQueue(q);
}

function start(ids = null) {
  if (job.running) return { started: false, message: 'Er loopt al een verzending.' };
  if (!config.key()) return { started: false, message: 'Er is nog geen toegangssleutel voor SIBA ingesteld (SIBA → Config).' };
  const rows = eligible(ids);
  if (!rows.length) return { started: false, message: 'Er is niets te versturen.' };
  const env = config.environment();
  Object.assign(job, { running: true, total: rows.length, done: 0, ok: 0, problems: 0, stopped: '', message: 'Starten…', startedAt: new Date().toISOString(), finishedAt: null, env, results: [] });

  (async () => {
    let rejectedInARow = 0;
    try {
      for (const row of rows) {
        const b = bookings.find(row.id);
        const name = b?.guestName || `Boeking ${row.id}`;
        job.message = `Versturen: ${name} (${job.done + 1}/${job.total})`;
        // Opnieuw omzetten vlak voor het versturen: de gegevens kunnen sinds de controle gewijzigd zijn
        const c = b ? convert(b, b.checkinRecord) : { ok: false, error: 'Boeking niet gevonden' };
        if (!c.ok) {
          queue.patch(row.id, { status: 'failed', message: c.error, errors: [], lastAt: new Date().toISOString() });
          job.results.push({ id: row.id, name, status: 'failed', message: c.error });
          job.problems += 1; job.done += 1;
          continue;
        }

        queue.patch(row.id, { status: 'sending', message: '', errors: [], lastAt: new Date().toISOString() });
        const r = await client.send(c.xml);
        const at = new Date().toISOString();
        log({ id: row.id, name, at, env, status: r.status, message: r.message, errors: r.errors, raw: r.raw, xml: c.xml });

        if (r.status === 'ok') {
          rejectedInARow = 0;
          if (env === 'production') {
            sent.mark(row.id, 'sent', 'api'); // haalt de boeking ook uit de wachtrij
          } else {
            queue.patch(row.id, { status: 'tested', message: 'Testomgeving: aangenomen. Niet als doorgestuurd gemarkeerd.', errors: [], lastAt: at });
          }
          job.ok += 1;
        } else {
          queue.patch(row.id, { status: r.status, message: r.message, errors: r.errors, lastAt: at });
          job.problems += 1;
          rejectedInARow = r.status === 'rejected' ? rejectedInARow + 1 : 0;
        }
        job.results.push({ id: row.id, name, status: r.status, message: r.message });
        job.done += 1;

        // Stoppen als doorgaan geen zin heeft of gevaarlijk is
        if (r.status === 'uncertain') { job.stopped = 'Gestopt: geen duidelijk antwoord van SIBA. Controleer eerst of dit bestand is aangekomen.'; break; }
        if (r.status === 'failed') { job.stopped = `Gestopt: ${r.message}`; break; }
        if (rejectedInARow >= 3) { job.stopped = 'Gestopt na 3 afwijzingen achter elkaar: kijk eerst naar de melding van SIBA.'; break; }
      }
    } catch (err) {
      job.stopped = `Onverwachte fout: ${err.message}`;
      // Een boeking die nog 'sending' stond, is onzeker
      recover();
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      job.message = job.stopped || `Klaar: ${job.ok} aangenomen, ${job.problems} met een probleem.`;
    }
  })();

  return { started: true, message: `Versturen gestart voor ${rows.length} ${rows.length === 1 ? 'boeking' : 'boekingen'}.` };
}

// Onzekere boeking afhandelen: 'sent' = je hebt bij SIBA gezien dat hij is aangekomen, 'retry' = opnieuw laten versturen
function resolve(id, action) {
  const e = store.queue()[String(id)];
  if (!e || e.status !== 'uncertain') return false;
  if (action === 'sent') { sent.mark(id, 'sent', 'handmatig'); return true; }
  if (action === 'retry') { queue.patch(id, { status: undefined, message: '', errors: [] }); return true; }
  return false;
}

module.exports = { job, start, recover, eligible, resolve };
