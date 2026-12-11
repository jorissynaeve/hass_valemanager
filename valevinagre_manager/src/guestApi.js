'use strict';

// Het adres van de online check-in zoals de Smoobu-gastapp het zelf kent. De API van de gastapp (die ook de Smoobu-token van de boeking gebruikt)
// geeft per boeking `onlineCheckInUrl`; dat is de pagina waar de gast direct kan inchecken. Is dat veld leeg of is Smoobu niet bereikbaar,
// dan blijft de knop naar de gastapp wijzen. Smoobu vervangt dit adres zelf na 30 dagen, dus het wordt maar kort onthouden.

const ENDPOINT = 'https://login.smoobu.com/api-guest/bookings/';
const TTL_MS = 10 * 60_000;
const TTL_FAIL_MS = 2 * 60_000;
const TIMEOUT_MS = 3000;
const MAX_ENTRIES = 500;
const cache = new Map(); // bookingId -> { url, until }

const valid = (raw) => {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && /(^|\.)smoobu\.com$/.test(u.hostname) ? u.toString() : '';
  } catch {
    return '';
  }
};

// token: de Smoobu-token van de boeking (uit de gastenapp-link). Geeft '' als er geen (bruikbaar) adres is; gooit nooit.
async function onlineCheckInUrl(bookingId, token) {
  if (!token || !/^\d{1,12}$/.test(String(bookingId))) return '';
  const id = String(bookingId);
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit.url;
  let url = '';
  let ttl = TTL_FAIL_MS;
  try {
    const r = await fetch(ENDPOINT + id, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (r.ok) {
      const j = await r.json();
      url = valid(j?.data?.onlineCheckInUrl);
      ttl = TTL_MS;
    }
  } catch {
    // niet bereikbaar of ongeldig antwoord: terugvallen op de gastapp
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(id, { url, until: Date.now() + ttl });
  return url;
}

module.exports = { onlineCheckInUrl, valid };
