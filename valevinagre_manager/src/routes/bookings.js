'use strict';

const router = require('express').Router();
const bookings = require('../bookings');
const dates = require('../dates');
const store = require('../store');
const charge = require('../charge');
const portal = require('../portal');
const web = require('../web');
const { describeGuest } = require('../checkin');
const sent = require('../sent');
const { backTarget } = require('../back');
const { convert } = require('../siba/builder');

const SCOPES = { upcoming: 'Komend', past: 'Afgelopen', all: 'Alles' };

router.get('/', (req, res) => {
  const today = dates.today();
  const scope = SCOPES[req.query.scope] ? req.query.scope : 'upcoming';
  const property = String(req.query.property || '');
  const q = String(req.query.q || '').trim().toLowerCase();
  const from = dates.isValidDate(req.query.from) ? req.query.from : '';
  const to = dates.isValidDate(req.query.to) ? req.query.to : '';
  const siba = ['open', 'sent', 'skipped'].includes(req.query.siba) ? req.query.siba : '';

  let rows = bookings.all();
  if (property) rows = rows.filter((b) => String(b.apartmentId) === property);
  if (siba === 'open') rows = rows.filter((b) => !b.siba);
  if (siba === 'sent') rows = rows.filter((b) => b.siba?.state === 'sent');
  if (siba === 'skipped') rows = rows.filter((b) => b.siba?.state === 'skipped');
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
    filter: { property, q, from, to, siba }, customPeriod: !!(from || to),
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
      conversion: tab === 'guests' && record?.guests?.length ? convert(booking, record) : null,
      job: web.job, webState: store.web(), loggingIn: web.isLoggingIn(),
      chargeLinked: charge.houseOf(booking.apartmentId) !== null, chargeUrl: charge.publicLink(booking.id),
      portalUrl: portal.link(booking), portalShort: portal.shortLink(booking), portalPath: portal.path(booking),
      msg: String(req.query.msg || ''), err: String(req.query.err || ''),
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

// Doorgestuurd / overgeslagen / weer open zetten. Alleen administratie in de add-on; er wordt niets naar SIBA verstuurd.
router.post('/:id/sent', (req, res, next) => {
  const booking = bookings.find(req.params.id);
  if (!booking) return next();
  const action = String(req.body.action || '');
  if (!['sent', 'skipped', 'clear'].includes(action)) return res.status(400).send('Ongeldige actie.');
  sent.mark(booking.id, action);
  // Terug naar de pagina waar je vandaan kwam (alleen eigen, relatieve paden)
  return res.redirect(req.base + backTarget(req.body.back, `/bookings/${encodeURIComponent(booking.id)}`));
});

module.exports = router;
