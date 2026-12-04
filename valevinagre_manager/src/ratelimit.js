'use strict';

// Teller per sleutel (IP) in een vast tijdvenster, in het geheugen. Genoeg om raden van boeking-id's te vertragen.
const MAX_KEYS = 5000; // voorkomt dat het geheugen volloopt bij veel verschillende IP's

function counter(windowMs) {
  const hits = new Map(); // sleutel -> { n, reset }
  const sweep = () => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  };
  setInterval(sweep, windowMs).unref();

  return {
    count(key) {
      const h = hits.get(key);
      return h && h.reset > Date.now() ? h.n : 0;
    },
    add(key) {
      const now = Date.now();
      let h = hits.get(key);
      if (!h || h.reset <= now) {
        if (hits.size >= MAX_KEYS) { sweep(); if (hits.size >= MAX_KEYS) hits.clear(); }
        h = { n: 0, reset: now + windowMs };
        hits.set(key, h);
      }
      h.n += 1;
      return h.n;
    },
    retryAfter(key) {
      const h = hits.get(key);
      return h ? Math.max(1, Math.ceil((h.reset - Date.now()) / 1000)) : 1;
    },
  };
}

module.exports = { counter };
