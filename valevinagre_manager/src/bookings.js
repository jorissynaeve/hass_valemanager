'use strict';

// Boekingen uit de Smoobu-cache, samengevoegd met de check-in-gegevens.

const store = require('./store');
const dates = require('./dates');
const { summarize } = require('./checkin');

function all() {
  const cache = store.bookingCache();
  const checkins = store.checkins();
  return cache.bookings.map((b) => ({
    ...b,
    nights: Math.max(0, dates.diffDays(b.arrival, b.departure)),
    guests: (b.adults || 0) + (b.children || 0),
    checkin: summarize(checkins[b.id]),
  }));
}

function find(id) {
  const b = all().find((x) => x.id === String(id));
  return b ? { ...b, checkinRecord: store.checkins()[b.id] || null } : null;
}

const apartments = () => store.bookingCache().apartments;

module.exports = { all, find, apartments };
