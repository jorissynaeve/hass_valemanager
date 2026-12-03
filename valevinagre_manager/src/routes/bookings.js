'use strict';

const router = require('express').Router();
const bookings = require('../bookings');
const dates = require('../dates');
const store = require('../store');
const web = require('../web');
const { describeGuest } = require('../checkin');

const SCOPES = { upcoming: 'Komend', past: 'Afgelopen', all: 'Alles' };

router.get('/', (req, res) => {
  const today = dates.today();
  const scope = SCOPES[req.query.scope] ? req.query.scope : 'upcoming';
  const property = String(req.query.property || '');
  const q = String(req.query.q || '').trim().toLowerCase();
  const from = dates.isValidDate(req.query.from) ? req.query.from : '';
  const to = dates.isValidDate(req.query.to) ? req.query.to : '';

  let rows = bookings.all();
  if (property) rows = rows.filter((b) => String(b.apartmentId) === property);
  if (q) rows = rows.filter((b) => `${b.guestName} ${b.id} ${b.reference} ${b.email}`.toLowerCase().includes(q));
  if (from || to) {
    // Een eigen periode wint van het tabblad: alles wat in die periode (deels) valt.
    if (from) rows = rows.filter((b) => b.departure >= from);
    if (to) rows = rows.filter((b) => b.arrival <= to);
  } else if (scope === 'upcoming') {
    rows = rows.filter((b) => b.departure >= today);
  } else if (scope === 'past') {
    rows = rows.filter((b) => b.departure < today);
  }
  const ascending = !(from || to) && scope === 'upcoming';
  rows.sort((a, b) => (ascending ? a.arrival.localeCompare(b.arrival) : b.arrival.localeCompare(a.arrival)));

  res.render('bookings/list', {
    title: 'Boekingen', bookings: rows, scope, scopes: SCOPES, today,
    filter: { property, q, from, to }, customPeriod: !!(from || to),
    apartments: bookings.apartments(), cache: store.bookingCache(),
  });
});

function detail(view, tab) {
  return (req, res, next) => {
    const booking = bookings.find(req.params.id);
    if (!booking) return next();
    const record = booking.checkinRecord;
    res.render(view, {
      title: booking.guestName || `Boeking ${booking.id}`, booking, tab, record,
      guests: (record?.guests || []).map(describeGuest),
      job: web.job, webState: store.web(), loggingIn: web.isLoggingIn(),
      msg: String(req.query.msg || ''),
    });
  };
}
router.get('/:id', detail('bookings/details', 'details'));
router.get('/:id/guests', detail('bookings/guests', 'guests'));

// Check-in-gegevens van één boeking opnieuw ophalen (op de achtergrond; de pagina ververst zichzelf).
router.post('/:id/refresh-checkin', (req, res, next) => {
  const booking = bookings.find(req.params.id);
  if (!booking) return next();
  const r = web.refreshCheckins([booking.id]);
  const msg = r.started ? 'Ophalen gestart.' : r.message;
  res.redirect(`${req.base}/bookings/${encodeURIComponent(booking.id)}/guests?msg=${encodeURIComponent(msg)}`);
});

module.exports = router;
