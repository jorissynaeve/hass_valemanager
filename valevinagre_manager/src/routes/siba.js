'use strict';

// SIBA-registratie: welke boekingen zijn doorgestuurd? Alles staat in de add-on zelf (/data/sent.json).

const router = require('express').Router();
const store = require('../store');
const dates = require('../dates');
const bookings = require('../bookings');
const sent = require('../sent');

const back = (req, res, msg, err = false) => res.redirect(`${req.base}/siba?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

router.get('/', (req, res) => {
  const today = dates.today();
  const marks = Object.values(store.sent());
  res.render('siba/index', {
    title: 'SIBA',
    sentCount: marks.filter((s) => s.state === 'sent').length,
    skippedCount: marks.filter((s) => s.state === 'skipped').length,
    toSendCount: bookings.toSend(bookings.all(), today).length,
    sibaFrom: store.settings().sibaFrom || '',
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

// Een lijst boeking-id's overnemen als 'doorgestuurd'. Bestaande markeringen blijven ongewijzigd.
router.post('/import', (req, res) => {
  const ids = sent.parseIds(req.body.ids);
  if (!ids.length) return back(req, res, 'Geen boeking-id’s gevonden in de tekst.', true);
  const added = sent.addSent(ids, 'import');
  return back(req, res, `${ids.length} id's gelezen, ${added} nieuw als doorgestuurd gemarkeerd.`);
});

// 'Tellen vanaf': boekingen met een aankomst vóór deze datum komen niet in de lijst "nog door te sturen".
router.post('/settings', (req, res) => {
  const from = String(req.body.sibaFrom || '').trim();
  if (from && !dates.isValidDate(from)) return back(req, res, 'Ongeldige datum bij “Tellen vanaf”.', true);
  store.saveSettings({ ...store.settings(), sibaFrom: from });
  return back(req, res, from ? `Boekingen vanaf ${dates.formatDate(from)} worden meegeteld.` : 'Alle boekingen worden meegeteld.');
});

// Back-up: de volledige registratie als bestand (JSON)
router.get('/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="siba-doorgestuurd.json"');
  res.json(store.sent());
});

module.exports = router;
