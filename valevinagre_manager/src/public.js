'use strict';

// Publieke gastenpagina's op een eigen poort:
//  - het gastenportaal (`/?token=…&bookingId=…`, zelfde vorm als de gastenapp van Smoobu): boeking, online check-in en gastgids;
//  - `/<id>`: toegang tot dat portaal met achternaam + aankomstdatum, voor de link in een mailing;
//  - `/<id>/charging`: de laadsessies van één boeking, op basis van het boeking-id, zoals het altijd al was.
// Een aparte server op een eigen poort (PUBLIC_PORT): de beheer-UI (ingress) is nooit via deze poort bereikbaar.
// De laadpagina toont alleen niet-geheime gegevens (geen naam, geen e-mail, geen badges of namen van andere huizen).
// Het portaal toont gegevens van de gast zelf en vraagt daarom een token (of achternaam + aankomstdatum): een boekingsnummer is te raden.

const path = require('node:path');
const express = require('express');
const store = require('./store');
const i18n = require('./publicI18n');
const charge = require('./charge');
const portal = require('./portal');
const qr = require('./qr');
const guestApi = require('./guestApi');
const bookings = require('./bookings');
const dates = require('./dates');
const { counter } = require('./ratelimit');

const ROOT = path.join(__dirname, '..');
const REQUESTS = { max: 60, windowMs: 60_000 };      // per IP per minuut
const MISSES = { max: 10, windowMs: 10 * 60_000 };   // onbekende id's / foute gegevens per IP per 10 minuten (tegen raden)
const PER_BOOKING = { max: 20, windowMs: 60 * 60_000 }; // foute pogingen per boekingsnummer per uur, ongeacht het IP (tegen verspreid raden)

// Zet de taal van deze response (teksten en notatie van datum en bedrag).
function setLang(res, code) {
  res.locals.lang = code;
  res.locals.t = i18n.translator(code);
  res.locals.fmt = i18n.formatters(code);
}

// De gast heeft niet zelf een taal gekozen (taalknop/cookie): dan de taal van zijn boeking in Smoobu, als wij die taal hebben.
// Pas toepassen nadat de toegang is gecontroleerd, anders verraadt de taal dat een boekingsnummer bestaat.
function useBookingLang(res, booking) {
  if (res.locals.langSource === 'query' || res.locals.langSource === 'cookie') return;
  const code = i18n.fromBookingLanguage(booking.language);
  if (code) setLang(res, code);
}

function createApp() {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.disable('x-powered-by');
  app.disable('etag');
  // Geen 'trust proxy': het IP is dat van de verbinding. Zet je er later een reverse proxy voor, pas dat dan aan.

  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    // Taal: ?lang= > cookie (eerdere keuze) > taal van de boeking (zodra we de boeking kennen, zie useBookingLang) > Accept-Language > Engels
    const { code, explicit, source } = i18n.detectLang(req);
    if (explicit) res.append('Set-Cookie', `lang=${code}; Path=/; Max-Age=31536000; SameSite=Lax`);
    res.locals.langSource = source;
    res.locals.langs = i18n.LANGS;
    setLang(res, code);
    // Taalwissel behoudt de rest van de query (token, boeking, onderdeel)
    res.locals.langHref = (to) => {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(req.query)) if (k !== 'lang' && typeof v === 'string') q.set(k, v);
      q.set('lang', to);
      return `?${q}`;
    };
    next();
  });

  // Alleen deze mappen (en één script) zijn publiek (niet de rest van public/).
  const asset = { maxAge: '1d', index: false, dotfiles: 'ignore' };
  app.use('/css', express.static(path.join(ROOT, 'public', 'css'), { ...asset, maxAge: 0, etag: true }));
  app.use('/fonts', express.static(path.join(ROOT, 'public', 'fonts'), asset));
  app.use('/img', express.static(path.join(ROOT, 'public', 'img'), asset));
  // Eén script, alleen voor het toegangsformulier (de rest van public/js is voor de beheer-UI)
  app.get('/js/gate.js', (req, res) => res.type('js').sendFile(path.join(ROOT, 'public', 'js', 'gate.js'), { maxAge: 0 }));

  const requests = counter(REQUESTS.windowMs);
  const misses = counter(MISSES.windowMs);
  const perBooking = counter(PER_BOOKING.windowMs);
  const message = (res, status, key, extra = {}) => res.status(status).render('public/message', { msg: key, ...extra });
  const tooMany = (req, res, secs) => { res.set('Retry-After', String(secs)); return message(res, 429, 'too_many'); };

  app.use((req, res, next) => {
    const ip = String(req.socket.remoteAddress || '');
    if (requests.add(ip) > REQUESTS.max) return tooMany(req, res, requests.retryAfter(ip));
    return next();
  });

  app.get('/favicon.ico', (req, res) => res.status(204).end());
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Boeking van het portaal: boekingsnummer + token moeten kloppen. Elke mislukking telt mee tegen het raden;
  // 'onbekende boeking' en 'verkeerd token' zijn voor de bezoeker niet te onderscheiden.
  function portalBooking(req, res) {
    const ip = String(req.socket.remoteAddress || '');
    if (misses.count(ip) >= MISSES.max) { tooMany(req, res, misses.retryAfter(ip)); return null; }
    const id = req.query.bookingId;
    const booking = typeof id === 'string' && /^\d{1,12}$/.test(id) ? bookings.find(id) : null;
    if (!booking || !portal.verify(booking, req.query.token)) {
      misses.add(ip);
      message(res, 404, 'p_invalid');
      return null;
    }
    useBookingLang(res, booking);
    return booking;
  }

  // Verloop van het verblijf voor de kop van het portaal.
  function stayOf(booking, today) {
    const total = Math.max(1, dates.diffDays(booking.arrival, booking.departure));
    if (today < booking.arrival) return { phase: 'before', days: dates.diffDays(today, booking.arrival), total };
    if (today > booking.departure) return { phase: 'after', total };
    return { phase: 'during', night: Math.min(total, dates.diffDays(booking.arrival, today) + 1), total };
  }

  // Online check-in: alleen tot en met de dag van vertrek, en alleen als we de stand van zaken kennen.
  function checkinOf(booking, today) {
    if (today > booking.departure) return null;
    const c = booking.checkin;
    if (c.state === 'ok') return { state: 'done', guests: c.guests };
    if (c.state === 'partial') return { state: 'partial', done: c.complete, total: c.guests };
    if (c.state === 'nolink' || c.state === 'empty') return { state: 'todo' };
    return null; // 'unknown': nog niet opgehaald; liever niets zeggen dan iets verkeerds
  }

  async function portalPage(req, res) {
    const booking = portalBooking(req, res);
    if (!booking) return undefined;
    const { lang, fmt } = res.locals;
    const home = portal.path(booking);
    const vars = portal.variables(booking, fmt);
    const sections = portal.visibleFor(booking).map((s) => portal.localize(s, lang));
    const common = { brandHref: home, home, booking: { id: booking.id, apartment: booking.apartment } };

    if (req.query.section !== undefined) {
      const s = sections.find((x) => x.id === String(req.query.section));
      if (!s) return res.redirect(home);
      const wifiQr = s.wifi ? { svg: qr.svg(qr.wifiPayload(s.wifi), `WiFi ${s.wifi.ssid}`), ssid: s.wifi.ssid } : null;
      return res.render('public/section', { ...common, section: { title: s.title, html: portal.renderBody(s.body, vars), wifiQr } });
    }

    const today = dates.today();
    const checkin = checkinOf(booking, today);
    // Zolang er nog ingecheckt moet worden: rechtstreeks naar de check-in-pagina van Smoobu, anders naar de gastapp.
    const checkinHref = checkin && checkin.state !== 'done'
      ? (await guestApi.onlineCheckInUrl(booking.id, portal.smoobuToken(booking), lang)) || portal.smoobuUrl(booking)
      : '';
    return res.render('public/portal', {
      ...common,
      guide: sections.map((s) => ({ title: s.title, href: `${home}&section=${encodeURIComponent(s.id)}` })),
      chargeHref: charge.houseOf(booking.apartmentId) !== null ? `/${encodeURIComponent(booking.id)}/charging?token=${encodeURIComponent(portal.tokenOf(booking))}` : '',
      smoobuHref: portal.smoobuUrl(booking),
      stay: stayOf(booking, today),
      checkin,
      checkinHref,
      view: {
        guest: portal.firstName(booking.guestName), apartment: booking.apartment, id: booking.id,
        arrival: booking.arrival, departure: booking.departure, nights: booking.nights, adults: booking.adults, children: booking.children,
        checkInTime: portal.clockText(booking.checkIn), checkOutTime: portal.clockText(booking.checkOut),
        phone: booking.phone,
      },
    });
  }

  app.get('/', (req, res, next) => {
    if (req.query.bookingId !== undefined || req.query.token !== undefined) {
      return portalPage(req, res).catch(next);
    }
    if (req.query.id === undefined) return res.render('public/index', { error: false, value: '' });
    const id = String(req.query.id).trim();
    if (/^\d{1,12}$/.test(id)) return res.redirect(`/${id}`);
    return res.status(400).render('public/index', { error: true, value: id.slice(0, 20) });
  });

  // ---- /<boekingsnummer>: toegang tot het portaal met achternaam + aankomstdatum (bv. voor de link in een mailing)
  const gate = (res, id, error = false) => res.status(error ? 401 : 200).render('public/gate', { id, error });
  const idRoute = '/:id(\\d{1,12})';
  const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

  app.get(idRoute, (req, res) => gate(res, req.params.id));

  app.post(idRoute, express.urlencoded({ extended: false, limit: '4kb' }), (req, res) => {
    const ip = String(req.socket.remoteAddress || '');
    const id = req.params.id;
    if (misses.count(ip) >= MISSES.max) return tooMany(req, res, misses.retryAfter(ip));
    if (perBooking.count(id) >= PER_BOOKING.max) return tooMany(req, res, perBooking.retryAfter(id));
    const booking = bookings.find(id);
    // Onbekend boekingsnummer en foute gegevens geven dezelfde melding en tellen op dezelfde manier mee.
    if (!booking || !portal.credentialsMatch(booking, clip(req.body.lastName, 100), clip(req.body.arrival, 20))) {
      misses.add(ip);
      perBooking.add(id);
      return gate(res, id, true);
    }
    return res.redirect(303, portal.path(booking));
  });

  // ---- /<boekingsnummer>/charging: laadsessies van één boeking, zonder persoonsgegevens (dit was vroeger /<boekingsnummer>)
  app.get(`${idRoute}/charging`, async (req, res, next) => {
    try {
      const ip = String(req.socket.remoteAddress || '');
      if (misses.count(ip) >= MISSES.max) return tooMany(req, res, misses.retryAfter(ip));

      const booking = bookings.find(req.params.id);
      if (!booking) {
        misses.add(ip);
        return message(res, 404, 'not_found', { back: true });
      }

      let result;
      try {
        result = await charge.forBooking(booking);
      } catch (err) {
        if (!(err instanceof charge.ChargeUnavailable)) throw err;
        console.warn('[public]', err.message);
        res.set('Retry-After', '60');
        return message(res, 503, 'unavailable');
      }
      // Komt de gast uit het portaal (geldig token), dan een link terug; een verkeerd token negeren we gewoon.
      const portalHref = typeof req.query.token === 'string' && portal.verify(booking, req.query.token) ? portal.path(booking) : '';
      if (portalHref) useBookingLang(res, booking); // alleen met geldig token (de laadpagina zonder token is publiek en toont de taal van de browser)
      return res.render('public/charge', {
        portalHref, brandHref: portalHref || '/',
        booking: { id: booking.id, apartment: booking.apartment, arrival: booking.arrival, departure: booking.departure }, ...result,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.use((req, res) => message(res, 404, 'page_not_found', { back: true }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error('[public]', err);
    message(res, 500, 'error');
  });

  return app;
}

module.exports = { createApp };
