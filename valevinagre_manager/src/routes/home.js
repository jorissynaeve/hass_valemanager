'use strict';

const router = require('express').Router();
const store = require('../store');
const dates = require('../dates');
const bookings = require('../bookings');
const api = require('../smoobuApi');
const web = require('../web');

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
    toSend: bookings.toSend(list, today),
    sibaFrom: store.settings().sibaFrom || '',
    upcoming: list.filter((b) => b.departure >= today).length,
    cache: store.bookingCache(),
    hasApiKey: !!api.credentials(),
    webState: store.web(),
    job: web.job,
  });
});

module.exports = router;
