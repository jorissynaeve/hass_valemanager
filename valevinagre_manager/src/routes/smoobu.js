'use strict';

const router = require('express').Router();
const store = require('../store');
const api = require('../smoobuApi');
const web = require('../web');
const sent = require('../sent');
const dates = require('../dates');

const back = (req, res, msg, err = false) => res.redirect(`${req.base}/smoobu?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

router.get('/', (req, res) => {
  const { apiKey, apiSecret } = store.settings();
  res.render('smoobu/index', {
    title: 'Smoobu',
    cache: store.bookingCache(),
    hasKey: !!apiKey, hasSecret: !!apiSecret, keyHint: apiKey ? `…${apiKey.slice(-4)}` : '',
    webState: store.web(), job: web.job, loggingIn: web.isLoggingIn(), busy: web.isBusy(),
    checkinCount: Object.values(store.checkins()).filter((c) => c.status === 'ok').length,
    sibaFrom: store.settings().sibaFrom || '',
    sentCount: Object.values(store.sent()).filter((s) => s.state === 'sent').length,
    skippedCount: Object.values(store.sent()).filter((s) => s.state === 'skipped').length,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

// API-sleutel en -secret opslaan. Leeg laten = bestaande waarde behouden. Waarden gaan nooit terug naar de browser.
router.post('/api', async (req, res) => {
  const s = store.settings();
  const key = String(req.body.apiKey || '').trim();
  const secret = String(req.body.apiSecret || '').trim();
  store.saveSettings({ ...s, apiKey: key || s.apiKey, apiSecret: secret || s.apiSecret });
  if (!api.credentials()) return back(req, res, 'Vul zowel de API-sleutel als het secret in.', true);
  const r = await api.refreshBookings();
  return r.ok ? back(req, res, `Verbinding werkt: ${r.count} boekingen opgehaald.`) : back(req, res, r.error, true);
});

router.post('/api/clear', (req, res) => {
  const { apiKey, apiSecret, ...rest } = store.settings(); // eslint-disable-line no-unused-vars
  store.saveSettings(rest);
  back(req, res, 'API-gegevens gewist.');
});

router.post('/refresh', async (req, res) => {
  const r = await api.refreshBookings();
  return r.ok ? back(req, res, `${r.count} boekingen opgehaald.`) : back(req, res, r.error, true);
});

router.post('/checkins', (req, res) => {
  const r = web.refreshCheckins();
  return r.started ? back(req, res, 'Check-in-gegevens ophalen gestart.') : back(req, res, r.message, true);
});

router.post('/check', async (req, res) => {
  const r = await web.check();
  return r.ok ? back(req, res, 'Smoobu-sessie is geldig.') : back(req, res, r.message, true);
});

router.get('/status', (req, res) => {
  res.json({ job: web.job, loggingIn: web.isLoggingIn(), busy: web.isBusy() });
});

// ---- doorgestuurd naar SIBA: alles staat in de add-on zelf (/data/sent.json)
// 'Tellen vanaf': boekingen met een aankomst vóór deze datum komen niet in de lijst "nog door te sturen".
router.post('/sent/settings', (req, res) => {
  const from = String(req.body.sibaFrom || '').trim();
  if (from && !dates.isValidDate(from)) return back(req, res, 'Ongeldige datum bij “Tellen vanaf”.', true);
  store.saveSettings({ ...store.settings(), sibaFrom: from });
  return back(req, res, from ? `Boekingen vanaf ${dates.formatDate(from)} worden meegeteld.` : 'Alle boekingen worden meegeteld.');
});

// Back-up: de volledige registratie als bestand (JSON)
router.get('/sent/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="siba-doorgestuurd.json"');
  res.json(store.sent());
});

router.post('/sent/import', (req, res) => {
  const ids = sent.parseIds(req.body.ids);
  if (!ids.length) return back(req, res, 'Geen boeking-id’s gevonden in de tekst.', true);
  const added = sent.addSent(ids, 'import');
  return back(req, res, `${ids.length} id's gelezen, ${added} nieuw als doorgestuurd gemarkeerd.`);
});

// ---- login in de remote browser
router.get('/login', (req, res) => {
  res.render('smoobu/login', { title: 'Inloggen bij Smoobu', loggingIn: web.isLoggingIn(), busy: web.isBusy(), err: String(req.query.err || '') });
});

router.post('/login/start', async (req, res) => {
  const r = await web.startLogin();
  if (!r.started) return res.redirect(`${req.base}/smoobu/login?err=${encodeURIComponent(r.message)}`);
  return res.redirect(`${req.base}/smoobu/login`);
});

router.post('/login/finish', async (req, res) => {
  const r = await web.finishLogin();
  return r.ok ? back(req, res, 'Ingelogd: de sessie is bewaard.') : back(req, res, r.message || 'Inloggen niet gelukt.', true);
});

router.post('/login/cancel', async (req, res) => {
  await web.cancelLogin();
  back(req, res, 'Inloggen geannuleerd.');
});

module.exports = router;
