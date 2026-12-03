'use strict';

// Officiële Smoobu API, alleen lezen. Sinds 31 okt 2026 werkt de oude `Api-Key`-header niet meer:
// elk verzoek wordt ondertekend met HMAC-SHA256 (API key + API secret), zie https://docs.smoobu.com.
//
// Canonieke tekst (regels gescheiden door \n, zonder slotnewline):
//   METHOD, /pad, gesorteerde query (RFC 3986), timestamp, nonce, sha256-hex van de body, API key

const crypto = require('node:crypto');
const store = require('./store');
const dates = require('./dates');

const BASE = 'https://login.smoobu.com';

class SmoobuApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const rfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function sign(method, pathname, params, key, secret) {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${rfc3986(k)}=${rfc3986(String(v))}`)
    .join('&');
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nonce = crypto.randomUUID();
  const bodyHash = crypto.createHash('sha256').update('').digest('hex'); // alleen GET: lege body
  const canonical = [method, pathname, query, timestamp, nonce, bodyHash, key].join('\n');
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('base64');
  return {
    query,
    headers: { 'X-API-Key': key, 'X-Timestamp': timestamp, 'X-Nonce': nonce, 'X-Signature': signature, Accept: 'application/json' },
  };
}

const credentials = () => {
  const { apiKey, apiSecret } = store.settings();
  return apiKey && apiSecret ? { apiKey, apiSecret } : null;
};

async function get(pathname, params = {}) {
  const cred = credentials();
  if (!cred) throw new SmoobuApiError('Geen Smoobu API-sleutel en -secret ingesteld.', 0);
  const { query, headers } = sign('GET', pathname, params, cred.apiKey, cred.apiSecret);
  let res;
  try {
    res = await fetch(`${BASE}${pathname}${query ? `?${query}` : ''}`, { headers, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new SmoobuApiError(`Smoobu niet bereikbaar: ${err.cause?.code || err.message}`, 0);
  }
  if (res.status === 401) {
    throw new SmoobuApiError('Smoobu weigert de sleutel (401): controleer API-sleutel en secret, en of de klok van Home Assistant klopt (max. 5 min afwijking).', 401);
  }
  if (!res.ok) throw new SmoobuApiError(`Smoobu API gaf HTTP ${res.status}.`, res.status);
  return res.json();
}

const normalize = (b) => ({
  id: String(b.id),
  reference: b['reference-id'] || '',
  type: b.type || 'reservation',
  arrival: b.arrival,
  departure: b.departure,
  createdAt: b['created-at'] || '',
  modifiedAt: b.modifiedAt || b['modified-at'] || '',
  apartmentId: b.apartment?.id ?? null,
  apartment: b.apartment?.name || '',
  channel: b.channel?.name || '',
  guestName: b['guest-name'] || [b.firstname, b.lastname].filter(Boolean).join(' '),
  email: b.email || '',
  phone: b.phone || '',
  adults: b.adults ?? 0,
  children: b.children ?? 0,
  checkIn: b['check-in'] || '',
  checkOut: b['check-out'] || '',
  notice: b.notice || '',
  price: typeof b.price === 'number' ? b.price : null,
  pricePaid: b['price-paid'] ?? '',
  language: b.language || '',
  guestAppUrl: b['guest-app-url'] || '',
  blocked: !!b['is-blocked-booking'],
});

async function fetchApartments() {
  const j = await get('/api/apartments');
  return (j.apartments || []).map((a) => ({ id: a.id, name: a.name }));
}

// Alle boekingen (verleden en toekomst), geannuleerde en geblokkeerde periodes niet.
async function fetchBookings() {
  const today = dates.today();
  // Zonder from/to geeft Smoobu (naar het schijnt) alleen toekomstige boekingen; daarom expliciet een ruime periode.
  const params = {
    from: dates.addMonths(today, -36),
    to: dates.addMonths(today, 36),
    excludeBlocked: 'true',
    pageSize: 100,
  };
  const out = [];
  let page = 1;
  let pages = 1;
  while (page <= pages) {
    const j = await get('/api/reservations', { ...params, page });
    pages = j.page_count || 1;
    for (const b of j.bookings || []) if (b.type !== 'cancellation' && !b['is-blocked-booking']) out.push(normalize(b));
    page += 1;
  }
  return out;
}

let running = null;

// Haalt alles op en bewaart het. Bij een fout blijft de vorige inhoud staan; de fout wordt wel getoond.
function refreshBookings() {
  if (running) return running;
  running = (async () => {
    const cache = store.bookingCache();
    try {
      const [apartments, bookings] = await Promise.all([fetchApartments(), fetchBookings()]);
      bookings.sort((a, b) => a.arrival.localeCompare(b.arrival));
      store.saveBookingCache({ fetchedAt: new Date().toISOString(), error: null, apartments, bookings });
      return { ok: true, count: bookings.length };
    } catch (err) {
      store.saveBookingCache({ ...cache, error: err.message });
      return { ok: false, error: err.message };
    } finally {
      running = null;
    }
  })();
  return running;
}

module.exports = { refreshBookings, credentials, SmoobuApiError };
