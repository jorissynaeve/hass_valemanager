'use strict';

// SIBA-registratie: welke boekingen zijn doorgestuurd? Alles staat in de add-on zelf (/data/sent.json).
//   /siba         overzicht met statistieken en wat nog door te sturen is
//   /siba/config  lijst overnemen, 'tellen vanaf', back-up

const router = require('express').Router();
const store = require('../store');
const dates = require('../dates');
const bookings = require('../bookings');
const sent = require('../sent');
const queue = require('../queue');
const web = require('../web');
const sender = require('../sender');
const sibaConfig = require('../siba/config');
const { backTarget } = require('../back');
const { convert, sibaDate, suggestDate } = require('../siba/builder');
const overrides = require('../overrides');
const builderNames = require('../siba/nationalities');
const flash = require('../flash');

const backTo = (req, res, page, msg, err = false) => res.redirect(`${req.base}/siba/${page}?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

router.get('/', (req, res) => {
  const today = dates.today();
  const sibaFrom = store.settings().sibaFrom || '';
  const list = bookings.all();
  const open = bookings.toSend(list, today);
  const all = req.query.all === '1';
  // Wat al in de wachtrij staat valt hier weg (staat onder Wachtrij); de rest in 'klaar' en 'onvolledig'
  const todo = open.filter((b) => !b.queued);
  const klaar = todo.filter((b) => b.checkin.state === 'ok');
  const onvolledig = todo.filter((b) => b.checkin.state !== 'ok');
  const marks = store.sent();

  // Per aankomstmaand (alleen boekingen die al begonnen zijn en meetellen), laatste 12 maanden met boekingen
  const counted = list.filter((b) => b.arrival <= today && (!sibaFrom || b.arrival >= sibaFrom));
  const perMonth = new Map();
  for (const b of counted) {
    const ym = b.arrival.slice(0, 7);
    const row = perMonth.get(ym) || { ym, total: 0, sent: 0, skipped: 0, open: 0 };
    row.total += 1;
    if (b.siba?.state === 'sent') row.sent += 1;
    else if (b.siba?.state === 'skipped') row.skipped += 1;
    else row.open += 1;
    perMonth.set(ym, row);
  }
  const months = [...perMonth.values()].sort((a, b) => b.ym.localeCompare(a.ym)).slice(0, 12);

  // Controle op de import: horen de gemarkeerde id's bij boekingen die we uit Smoobu kennen?
  const known = new Set(list.map((b) => b.id));
  const sentIds = Object.keys(marks).filter((id) => marks[id].state === 'sent');

  res.render('siba/index', {
    title: 'SIBA', tab: 'overview', today, sibaFrom,
    klaar, onvolledig, all, job: web.job,
    sentCount: sentIds.length,
    queued: queue.count(),
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
    skippedCount: Object.values(marks).filter((s) => s.state === 'skipped').length,
    unmatched: sentIds.filter((id) => !known.has(id)).length,
    months,
  });
});

// ---- Wachtrij: boekingen met een compleet check-in klaarzetten om in één keer door te sturen ----

router.get('/queue', (req, res) => {
  const rows = queue.list();
  // Dezelfde fout bij meerdere boekingen (ook als SIBA ze afwees): eenmalig op te lossen
  const items = rows.filter((r) => !r.conversion.ok).map((r) => ({
    id: r.id, name: r.booking?.guestName || `Boeking ${r.id}`, kind: r.conversion.problem?.kind, value: r.conversion.problem?.value, message: r.conversion.error,
  }));
  for (const r of rows) {
    for (const p of r.sibaProblems || []) items.push({ id: r.id, name: r.booking?.guestName || `Boeking ${r.id}`, kind: p.kind, value: p.value, message: p.text, rejected: true });
  }
  const grouped = queue.group(items);
  res.render('siba/queue', {
    title: 'SIBA · Wachtrij', tab: 'queue', rows, groups: grouped.groups,
    okCount: rows.filter((r) => r.conversion.ok).length,
    job: sender.job, hasKey: !!sibaConfig.key(), env: sibaConfig.environment(), contactEmail: sibaConfig.email(),
    sendable: sender.eligible().length, canSend: !!sibaConfig.key() && sender.eligible().length > 0 && !sender.job.running,
    sendLog: store.sendLog().slice(0, 20),
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

// Meerdere boekingen tegelijk (selectie in de lijst) of één boeking (knop). Het resultaat wordt onthouden en na de
// redirect getoond: wat gelukt is en per mislukte boeking de reden en een oplossing.
const EMPTY = () => ({ added: [], already: [], failed: [] });

const withResult = (req, back, result) => {
  const sep = back.includes('?') ? '&' : '?';
  return `${req.base}${back}${sep}r=${flash.put({ ...result, back })}`;
};

// Na een oplossing voor één boeking: de eerdere melding (prev) blijft staan, alleen die ene boeking wordt bijgewerkt
// (uit de rode lijst naar de groene als het nu lukt, of met het nieuwe probleem als er nog iets is).
function mergeResult(prev, id, next, notice, bad = false) {
  const had = prev.failed.some((f) => f.id === id);
  const failed = had ? prev.failed.flatMap((f) => (f.id === id ? next.failed : [f])) : [...prev.failed, ...next.failed];
  return { added: [...prev.added, ...next.added], already: [...prev.already, ...next.already], failed, notice, bad };
}

const cleanId = (v) => (/^[0-9]+$/.test(String(v || '')) ? String(v) : '');

// De boeking opnieuw proberen na een oplossing (staat hij al in de wachtrij, dan is er niets te doen)
const retry = (id) => { queue.reopen(id); return queue.has(id) ? EMPTY() : queue.add([id]); };

// Foutmelding bij het opslaan: de eerdere melding blijft ongewijzigd staan
const errorResult = (token, notice) => ({ ...(flash.get(token) || EMPTY()), notice, bad: true });

router.post('/queue/add', (req, res) => {
  const ids = [].concat(req.body.ids || []).map(String).filter((id) => /^[0-9]+$/.test(id));
  const back = backTarget(req.body.back, '/siba');
  if (!ids.length) return res.redirect(withResult(req, back, { ...EMPTY(), notice: 'Selecteer eerst een of meer boekingen.', bad: true }));
  return res.redirect(withResult(req, back, queue.add(ids)));
});

// Het check-in van alle open boekingen met een onvolledig check-in opnieuw ophalen uit Smoobu (op de achtergrond)
router.post('/refresh-incomplete', (req, res) => {
  const ids = bookings.toSend(bookings.all(), dates.today()).filter((b) => !b.queued && b.checkin.state !== 'ok').map((b) => b.id);
  const r = ids.length ? web.refreshCheckins(ids) : { started: false, message: 'Niets op te halen.' };
  res.redirect(`${req.base}/siba?msg=${encodeURIComponent(r.started ? `Ophalen gestart voor ${ids.length} boekingen.` : r.message)}#onvolledig`);
});

// Alle boekingen die nog door te sturen zijn, een compleet check-in hebben en nog niet in de wachtrij staan
router.post('/queue/add-all', (req, res) => {
  const back = backTarget(req.body.back, '/siba');
  const ids = bookings.toSend(bookings.all(), dates.today()).filter((b) => b.checkin.state === 'ok' && !b.queued).map((b) => b.id);
  if (!ids.length) return res.redirect(withResult(req, back, { ...EMPTY(), notice: 'Er zijn geen boekingen met een compleet check-in die nog niet in de wachtrij staan.' }));
  return res.redirect(withResult(req, back, queue.add(ids)));
});

// Oplossing voor een onbekend land/nationaliteit of documenttype: eigen vertaling opslaan en alle boekingen met
// dezelfde fout opnieuw proberen (de vertaling geldt voor iedereen).
router.post('/alias', (req, res) => {
  const back = backTarget(req.body.back, '/siba/queue');
  const id = cleanId(req.body.id);
  const token = String(req.body.r || '');
  const type = String(req.body.type || '');
  const value = String(req.body.value || '');
  // boekingen die al in de wachtrij staan en dezelfde fout hadden, zijn nu ook opgelost
  const inQueue = queue.list().filter((r) => !r.conversion.ok && r.conversion.problem?.kind === type && queue.sameValue(r.conversion.problem.value, value)).length;
  const rejected = queue.rejectedWith(type, value); // door SIBA afgewezen om deze waarde
  try {
    builderNames.addAlias(type, value, String(req.body.code || ''));
  } catch (e) {
    return res.redirect(withResult(req, back, errorResult(token, e.message)));
  }
  const prev = flash.get(token) || EMPTY();
  if (req.body.noqueue) return res.redirect(withResult(req, back, { ...prev, notice: 'Vertaling opgeslagen.' }));

  for (const rid of rejected) queue.reopen(rid);
  const ids = new Set(id ? [id] : []);
  for (const f of prev.failed) if (f.kind === type && queue.sameValue(f.value, value)) ids.add(f.id);

  let result = prev;
  for (const one of ids) result = mergeResult(result, one, retry(one));
  const total = ids.size + inQueue + rejected.filter((r) => !ids.has(r)).length;
  result.notice = `Vertaling opgeslagen${total ? `; geldt voor ${total} ${total === 1 ? 'boeking' : 'boekingen'}` : ''}.`;
  result.bad = false;
  return res.redirect(withResult(req, back, result));
});

// Oplossing voor een ongeldige of ontbrekende waarde: een eigen correctie opslaan (Smoobu blijft ongewijzigd) en de
// boeking opnieuw proberen. Velden komen binnen als  v:<gast>:<veld>  (gast -1 = aankomst/vertrek).
const FIELD_KEYS = new Set(['first name', 'last name', 'nationality', 'date of birth', 'document type', 'document number', 'country', 'city', 'arrival', 'departure']);
const DATE_KEYS = new Set(['date of birth', 'arrival', 'departure']);

// Datum zoals de gebruiker hem typt (of een herkenbare vergissing zoals 180996) -> SIBA-datum, of null
function parseDate(value, key) {
  const attempt = (text) => { try { return sibaDate(text, key, { key }); } catch { return null; } };
  return attempt(value) || attempt(suggestDate(value, key === 'date of birth'));
}

router.post('/override', (req, res) => {
  const back = backTarget(req.body.back, '/siba/queue');
  const id = cleanId(req.body.id);
  const token = String(req.body.r || '');
  if (!id) return res.redirect(withResult(req, back, errorResult(token, 'Boeking niet gevonden.')));

  const todo = [];
  for (const [name, raw] of Object.entries(req.body)) {
    const m = /^v:(-?\d+):(.+)$/.exec(name);
    if (!m) continue;
    const key = m[2].toLowerCase();
    const value = String(raw || '').trim();
    if (!value) continue; // leeg laten = niet aanpassen
    if (!FIELD_KEYS.has(key)) continue;
    if (DATE_KEYS.has(key)) {
      const stamp = parseDate(value, key);
      if (!stamp) return res.redirect(withResult(req, back, errorResult(token, `“${value}” is geen geldige datum. Gebruik dd.mm.jjjj.`)));
      const [y, mo, d] = stamp.slice(0, 10).split('-');
      todo.push([Number(m[1]), key, `${d}.${mo}.${y}`]);
    } else {
      todo.push([Number(m[1]), key, value]);
    }
  }
  if (!todo.length) return res.redirect(withResult(req, back, errorResult(token, 'Vul eerst een waarde in.')));
  // Ingevulde formulieren bevatten ook ongewijzigde velden: alleen wat echt verschilt wordt een correctie
  const current = bookings.find(id)?.checkinRecord;
  const now = (guest, key) => (guest === -1 ? current?.[key] : current?.guests?.[guest]?.find(([k]) => k.toLowerCase() === key)?.[1]) || '';
  const changed = todo.filter(([guest, key, value]) => String(now(guest, key)).trim() !== value);
  if (!changed.length) return res.redirect(withResult(req, back, errorResult(token, 'Er is niets gewijzigd: pas een waarde aan.')));
  for (const [guest, key, value] of changed) overrides.set(id, guest, key, value);
  if (req.body.noqueue) return res.redirect(withResult(req, back, { ...(flash.get(token) || EMPTY()), notice: 'Aanpassing opgeslagen.' }));
  return res.redirect(withResult(req, back, mergeResult(flash.get(token) || EMPTY(), id, retry(id), 'Aanpassing opgeslagen; boeking opnieuw geprobeerd.')));
});

router.post('/override/reset', (req, res) => {
  const id = cleanId(req.body.id);
  if (id) overrides.reset(id);
  res.redirect(req.base + backTarget(req.body.back, '/siba/queue'));
});

// SIBA-verbinding: NIPC, establishment, toegangssleutel (alleen overschreven als je iets invult), e-mail, omgeving
router.post('/connection', (req, res) => {
  const nipc = String(req.body.nipc || '').trim();
  const estab = String(req.body.estab || '').trim();
  const email = String(req.body.email || '').trim();
  const key = String(req.body.key || '').trim();
  const env = req.body.env === 'development' ? 'development' : 'production';
  if (!/^[0-9]{9}$/.test(nipc)) return backTo(req, res, 'config', 'Het NIPC bestaat uit 9 cijfers.', true);
  if (!/^[0-9]{1,2}$/.test(estab)) return backTo(req, res, 'config', 'Het establishment-nummer bestaat uit 1 of 2 cijfers (meestal 0 of 00).', true);
  if (email && !/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email)) return backTo(req, res, 'config', 'Dat e-mailadres lijkt niet te kloppen.', true);
  if (key && !/^[0-9]+$/.test(key)) return backTo(req, res, 'config', 'De toegangssleutel bestaat alleen uit cijfers.', true);
  const settings = store.settings();
  store.saveSettings({ ...settings, sibaNipc: nipc, sibaEstab: estab, sibaEmail: email, sibaEnv: env, ...(key ? { sibaKey: key } : {}) });
  return backTo(req, res, 'config', `SIBA-verbinding opgeslagen${key ? ' (nieuwe sleutel)' : ''}. Omgeving: ${env === 'production' ? 'productie' : 'test'}.`);
});

router.post('/connection/clear-key', (req, res) => {
  const { sibaKey, ...rest } = store.settings(); // eslint-disable-line no-unused-vars
  store.saveSettings(rest);
  backTo(req, res, 'config', 'Toegangssleutel verwijderd.');
});

router.post('/alias/delete', (req, res) => {
  builderNames.removeAlias(String(req.body.type || ''), String(req.body.key || ''));
  res.redirect(`${req.base}/siba/config?msg=${encodeURIComponent('Vertaling verwijderd.')}`);
});

// ---- Doorsturen: eerst een bevestigingspagina, daarna op de achtergrond versturen ----

const parseIdList = (v) => String(v || '').split(',').map((x) => x.trim()).filter((x) => /^[0-9]+$/.test(x));

router.get('/queue/send', (req, res) => {
  const ids = parseIdList(req.query.ids);
  const rows = sender.eligible(ids.length ? ids : null);
  if (!sibaConfig.key()) return res.redirect(`${req.base}/siba/queue?err=${encodeURIComponent('Stel eerst je SIBA-toegangssleutel in (SIBA → Config).')}`);
  if (!rows.length) return res.redirect(`${req.base}/siba/queue?err=${encodeURIComponent('Er is niets te versturen.')}`);
  return res.render('siba/send', { title: 'SIBA · Doorsturen', tab: 'queue', rows, ids, env: sibaConfig.environment(), contactEmail: sibaConfig.email() });
});

router.post('/queue/send', (req, res) => {
  if (req.body.confirm !== '1') return res.redirect(`${req.base}/siba/queue?err=${encodeURIComponent('Bevestig eerst dat je wilt doorsturen.')}`);
  const ids = parseIdList(req.body.ids);
  const r = sender.start(ids.length ? ids : null);
  res.redirect(`${req.base}/siba/queue?${r.started ? 'msg' : 'err'}=${encodeURIComponent(r.message)}`);
});

// Een boeking waarvan onzeker is of SIBA hem kreeg: als doorgestuurd markeren, of opnieuw proberen
router.post('/queue/:id/resolve', (req, res) => {
  const ok = sender.resolve(req.params.id, String(req.body.action || ''));
  res.redirect(`${req.base}/siba/queue?${ok ? 'msg' : 'err'}=${encodeURIComponent(ok ? 'Bijgewerkt.' : 'Dat kan niet voor deze boeking.')}`);
});

router.post('/queue/clear', (req, res) => {
  queue.clear();
  res.redirect(`${req.base}/siba/queue?msg=${encodeURIComponent('Wachtrij geleegd.')}`);
});

router.post('/queue/:id/remove', (req, res) => {
  queue.remove(req.params.id);
  res.redirect(req.base + backTarget(req.body.back, '/siba/queue'));
});

// Het SIBA-bestand van één boeking bekijken (alleen tonen, niets versturen)
router.get('/queue/xml/:id', (req, res, next) => {
  const b = bookings.find(req.params.id);
  if (!b) return next();
  const c = convert(b, b.checkinRecord);
  if (!c.ok) return res.status(422).type('text/plain').send(`Niet te converteren: ${c.error}`);
  return res.type('application/xml').send(c.xml);
});

router.get('/config', (req, res) => {
  res.render('siba/config', {
    title: 'SIBA · Config', tab: 'config',
    sibaFrom: store.settings().sibaFrom || '',
    aliases: builderNames.aliases(),
    conn: { nipc: sibaConfig.nipc(), estab: sibaConfig.estab(), email: sibaConfig.email(), env: sibaConfig.environment(), hasKey: !!sibaConfig.key() },
    sentCount: Object.values(store.sent()).filter((s) => s.state === 'sent').length,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

// Een lijst boeking-id's overnemen als 'doorgestuurd'. Bestaande markeringen blijven ongewijzigd.
router.post('/import', (req, res) => {
  const ids = sent.parseIds(req.body.ids);
  if (!ids.length) return backTo(req, res, 'config', 'Geen boeking-id’s gevonden in de tekst.', true);
  const added = sent.addSent(ids, 'import');
  return backTo(req, res, 'config', `${ids.length} id's gelezen, ${added} nieuw als doorgestuurd gemarkeerd.`);
});

// 'Tellen vanaf': boekingen met een aankomst vóór deze datum komen niet in de lijst "nog door te sturen".
router.post('/settings', (req, res) => {
  const from = String(req.body.sibaFrom || '').trim();
  if (from && !dates.isValidDate(from)) return backTo(req, res, 'config', 'Ongeldige datum bij “Tellen vanaf”.', true);
  store.saveSettings({ ...store.settings(), sibaFrom: from });
  return backTo(req, res, 'config', from ? `Boekingen vanaf ${dates.formatDate(from)} worden meegeteld.` : 'Alle boekingen worden meegeteld.');
});

// Back-up: doorgestuurd en overgeslagen boekingen, 'tellen vanaf' en eigen vertalingen als één bestand (JSON)
router.get('/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="siba-backup.json"');
  res.json({ type: 'valevinagre-siba-backup', version: 2, exportedAt: new Date().toISOString(), sent: store.sent(), sibaFrom: store.settings().sibaFrom || '', aliases: builderNames.aliases() });
});

// Terugzetten uit zo'n bestand. Er wordt alleen aangevuld: bestaande markeringen, een ingestelde 'tellen vanaf' en
// bestaande vertalingen blijven ongewijzigd. Het oude formaat (alleen { id: { state } }) wordt ook gelezen.
router.post('/restore', (req, res) => {
  let data;
  try { data = JSON.parse(String(req.body.backup || '')); } catch { return backTo(req, res, 'config', 'Dit is geen geldig back-upbestand (JSON).', true); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return backTo(req, res, 'config', 'Dit is geen geldig back-upbestand.', true);
  const isNew = data.type === 'valevinagre-siba-backup';
  const marks = isNew ? data.sent : data;
  const addedMarks = sent.restore(marks);
  let from = false;
  if (isNew && dates.isValidDate(String(data.sibaFrom || '')) && !store.settings().sibaFrom) {
    store.saveSettings({ ...store.settings(), sibaFrom: data.sibaFrom });
    from = true;
  }
  let aliasCount = 0;
  const have = builderNames.aliases();
  if (isNew) {
    for (const type of ['country', 'doctype']) {
      for (const [key, code] of Object.entries(data.aliases?.[type] || {})) {
        if (key in have[type]) continue;
        try { builderNames.addAlias(type, key, code); aliasCount += 1; } catch { /* ongeldige vertaling overslaan */ }
      }
    }
  }
  const parts = [`${addedMarks} markeringen`, `${aliasCount} vertalingen`];
  if (from) parts.push('“tellen vanaf”');
  return backTo(req, res, 'config', `Teruggezet: ${parts.join(', ')} (nieuw toegevoegd; bestaande gegevens bleven ongewijzigd).`);
});

module.exports = router;
