'use strict';

// Boekingen uit de Smoobu-cache, samengevoegd met de check-in-gegevens.

const store = require('./store');
const dates = require('./dates');
const { summarize } = require('./checkin');
const sent = require('./sent');
const overrides = require('./overrides');

function all() {
  const cache = store.bookingCache();
  const checkins = store.checkins();
  const queue = store.queue();
  return cache.bookings.map((b) => ({
    ...b,
    nights: Math.max(0, dates.diffDays(b.arrival, b.departure)),
    guests: (b.adults || 0) + (b.children || 0),
    checkin: summarize(overrides.apply(b.id, checkins[b.id])),
    siba: sent.get(b.id), // null = nog niet doorgestuurd
    queued: queue[b.id] || null, // staat in de SIBA-wachtrij
  }));
}

// Nog niet doorgestuurd en de gast is er al (of komt vandaag): dit moet nog naar SIBA.
// 'sibaFrom' (instelling) laat oude boekingen van vóór de start van de registratie buiten beschouwing.
function toSend(list, today) {
  const from = store.settings().sibaFrom || '';
  return list
    .filter((b) => !b.siba && b.arrival <= today && (!from || b.arrival >= from))
    .sort((a, b) => a.arrival.localeCompare(b.arrival));
}

function find(id) {
  const b = all().find((x) => x.id === String(id));
  return b ? { ...b, checkinRecord: overrides.apply(b.id, store.checkins()[b.id]) || null } : null;
}

const apartments = () => store.bookingCache().apartments;

module.exports = { all, find, apartments, toSend };
