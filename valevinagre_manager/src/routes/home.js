'use strict';

const router = require('express').Router();
const store = require('../store');
const dates = require('../dates');
const bookings = require('../bookings');
const api = require('../smoobuApi');
const web = require('../web');
const charge = require('../charge');

router.get('/', (req, res) => {
  const today = dates.today();
  const until = dates.addDays(today, 7);
  const list = bookings.all();
  res.render('home', {
    title: 'Overzicht',
    today, until,
    staying: list.filter((b) => b.arrival <= today && b.departure > today),
    arrivals: list.filter((b) => b.arrival >= today && b.arrival <= until),
    departures: list.filter((b) => b.departure >= today && b.departure <= until),
    followUp: list.filter((b) => b.arrival >= today && b.arrival <= dates.addDays(today, 14) && b.checkin.state !== 'ok'),
    upcoming: list.filter((b) => b.departure >= today).length,
    cache: store.bookingCache(),
    haLinks: charge.haLinks(store.bookingCache().apartments),
    hasApiKey: !!api.credentials(),
    webState: store.web(),
    job: web.job,
  });
});

module.exports = router;
