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
const { backTarget } = require('../back');
const { convert } = require('../siba/builder');

const backTo = (req, res, page, msg, err = false) => res.redirect(`${req.base}/siba/${page}?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

router.get('/', (req, res) => {
  const today = dates.today();
  const sibaFrom = store.settings().sibaFrom || '';
  const list = bookings.all();
  const open = bookings.toSend(list, today);
  const ready = req.query.ready === '1';
  const shown = ready ? open.filter((b) => b.checkin.state === 'ok') : open;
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
    open, shown, ready, openReady: open.filter((b) => b.checkin.state === 'ok').length,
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
  res.render('siba/queue', {
    title: 'SIBA · Wachtrij', tab: 'queue', rows,
    okCount: rows.filter((r) => r.conversion.ok).length,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

// Meerdere boekingen tegelijk (selectie in de lijst) of één boeking (knop)
router.post('/queue/add', (req, res) => {
  const ids = [].concat(req.body.ids || []).map(String).filter((id) => /^[0-9]+$/.test(id));
  const back = backTarget(req.body.back, '/siba');
  const sep = back.includes('?') ? '&' : '?';
  if (!ids.length) return res.redirect(`${req.base}${back}${sep}err=${encodeURIComponent('Selecteer eerst een of meer boekingen.')}`);
  const r = queue.add(ids);
  const parts = [];
  if (r.added) parts.push(`${r.added} ${r.added === 1 ? 'boeking' : 'boekingen'} in de wachtrij gezet.`);
  if (r.skipped.length) parts.push(`Niet toegevoegd: ${r.skipped.map((s) => `${s.name} (${s.why})`).join('; ')}.`);
  const key = r.skipped.length && !r.added ? 'err' : 'msg';
  return res.redirect(`${req.base}${back}${sep}${key}=${encodeURIComponent(parts.join(' ') || 'Stond al in de wachtrij.')}`);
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

// Back-up: de volledige registratie als bestand (JSON)
router.get('/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="siba-doorgestuurd.json"');
  res.json(store.sent());
});

module.exports = router;
