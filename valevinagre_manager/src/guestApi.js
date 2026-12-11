'use strict';

// Het adres van de online check-in zoals de Smoobu-gastapp het zelf kent. De API van de gastapp (die ook de Smoobu-token van de boeking gebruikt)
// geeft per boeking `onlineCheckInUrl` (bovenaan in het antwoord, bv. https://login.smoobu.com/en/online-check-in/check-in/<code>); dat is de pagina
// waar de gast direct kan inchecken. De gastapp toont de check-in alleen vóór aankomst, daarna is het veld leeg. Is dat veld leeg of is Smoobu niet bereikbaar,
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

// Smoobu zet de taal als eerste padonderdeel (/en/…); dezelfde taalvarianten kent Smoobu voor [onlineCheckInLinkNL] enz.
const LANGS = new Set(['en', 'nl', 'fr', 'de']);
const inLang = (url, lang) => (url && LANGS.has(lang) ? url.replace(/^(https:\/\/[^/]+)\/[a-z]{2}\/online-check-in\//, `$1/${lang}/online-check-in/`) : url);

// token: de Smoobu-token van de boeking (uit de gastenapp-link). lang: taal van het portaal. Geeft '' als er geen (bruikbaar) adres is; gooit nooit.
async function onlineCheckInUrl(bookingId, token, lang = '') {
  if (!token || !/^\d{1,12}$/.test(String(bookingId))) return '';
  const id = String(bookingId);
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return inLang(hit.url, lang);
  let url = '';
  let ttl = TTL_FAIL_MS;
  try {
    const r = await fetch(ENDPOINT + id, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (r.ok) {
      const j = await r.json();
      url = valid((j?.data ?? j)?.onlineCheckInUrl);
      ttl = TTL_MS;
    }
  } catch {
    // niet bereikbaar of ongeldig antwoord: terugvallen op de gastapp
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(id, { url, until: Date.now() + ttl });
  return inLang(url, lang);
}

module.exports = { onlineCheckInUrl, valid, inLang };
