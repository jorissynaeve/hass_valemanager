'use strict';

// Beheer van het gastenportaal: de secties van de gastgids (wifi, huisregels, …) en de links per boeking.

const router = require('express').Router();
const store = require('../store');
const bookings = require('../bookings');
const dates = require('../dates');
const charge = require('../charge');
const portal = require('../portal');
const { LANGS } = require('../publicI18n');

const back = (req, res, msg, err = false, to = '/portal') => res.redirect(`${req.base}${to}?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);
const apartments = () => store.bookingCache().apartments;
const scopeLabel = (s) => {
  if (!s.apartments?.length) return 'Alle accommodaties';
  const names = apartments().filter((a) => s.apartments.includes(String(a.id))).map((a) => a.name);
  return names.length ? names.join(', ') : 'Geen bekende accommodatie';
};

router.get('/', (req, res) => {
  const today = dates.today();
  // Een paar boekingen om het portaal mee te openen: lopend en komend, anders de laatste
  const all = bookings.all();
  const current = all.filter((b) => b.departure >= today).sort((a, b) => a.arrival.localeCompare(b.arrival));
  const sample = (current.length ? current : all.sort((a, b) => b.arrival.localeCompare(a.arrival))).slice(0, 5);
  res.render('portal/index', {
    title: 'Portaal',
    sections: portal.sections().map((s) => ({ ...s, scope: scopeLabel(s) })),
    samples: sample.map((b) => ({ b, link: portal.link(b), short: portal.shortLink(b), path: portal.path(b) })),
    publicUrl: charge.config().publicUrl,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

function form(req, res, section) {
  res.render('portal/form', {
    title: section ? 'Sectie bewerken' : 'Nieuwe sectie',
    section: section || { id: '', title: '', body: '', apartments: [], tr: {} },
    apartments: apartments(), langs: LANGS, limits: portal.LIMITS,
    err: String(req.query.err || ''),
  });
}

router.get('/new', (req, res) => form(req, res, null));

router.get('/:id', (req, res, next) => {
  const section = portal.find(req.params.id);
  return section ? form(req, res, section) : next();
});

router.post('/save', (req, res) => {
  const id = String(req.body.id || '');
  if (id && !portal.find(id)) return back(req, res, 'Die sectie bestaat niet meer.', true);
  const tr = {};
  for (const l of LANGS) tr[l.code] = { title: req.body[`tr_${l.code}_title`], body: req.body[`tr_${l.code}_body`] };
  const result = portal.save({ id, title: req.body.title, body: req.body.body, apartments: req.body.apartments, tr });
  if (result.error) return back(req, res, result.error, true, id ? `/portal/${encodeURIComponent(id)}` : '/portal/new');
  return back(req, res, `“${result.section.title}” opgeslagen.`);
});

router.post('/:id/move', (req, res, next) => {
  if (!portal.find(req.params.id)) return next();
  if (['up', 'down'].includes(req.body.dir)) portal.move(req.params.id, req.body.dir);
  return res.redirect(`${req.base}/portal`);
});

router.post('/:id/delete', (req, res, next) => {
  const section = portal.find(req.params.id);
  if (!section) return next();
  portal.remove(section.id);
  return back(req, res, `“${section.title}” verwijderd.`);
});

module.exports = router;
