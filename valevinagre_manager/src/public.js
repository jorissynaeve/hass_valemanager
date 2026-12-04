'use strict';

// Kleine publieke pagina: laadsessies van één boeking, op basis van het boeking-id.
// Een aparte server op een eigen poort (PUBLIC_PORT): de beheer-UI (ingress) is nooit via deze poort bereikbaar.
// Alleen leesbare, niet-geheime gegevens: geen gastnaam, geen e-mail, geen badges of namen van andere huizen.

const path = require('node:path');
const express = require('express');
const store = require('./store');
const i18n = require('./publicI18n');
const charge = require('./charge');
const { counter } = require('./ratelimit');

const ROOT = path.join(__dirname, '..');
const REQUESTS = { max: 60, windowMs: 60_000 };      // per IP per minuut
const MISSES = { max: 10, windowMs: 10 * 60_000 };   // onbekende id's per IP per 10 minuten (tegen raden)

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
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    // Taal: ?lang= > cookie > Accept-Language > Engels (zoals de gastenpagina van de channel-manager)
    const { code, explicit } = i18n.detectLang(req);
    if (explicit) res.append('Set-Cookie', `lang=${code}; Path=/; Max-Age=31536000; SameSite=Lax`);
    res.locals.lang = code;
    res.locals.langs = i18n.LANGS;
    res.locals.t = i18n.translator(code);
    res.locals.fmt = i18n.formatters(code);
    next();
  });

  // Alleen deze drie mappen zijn publiek (niet de rest van public/).
  const asset = { maxAge: '1d', index: false, dotfiles: 'ignore' };
  app.use('/css', express.static(path.join(ROOT, 'public', 'css'), { ...asset, maxAge: 0, etag: true }));
  app.use('/fonts', express.static(path.join(ROOT, 'public', 'fonts'), asset));
  app.use('/img', express.static(path.join(ROOT, 'public', 'img'), asset));

  const requests = counter(REQUESTS.windowMs);
  const misses = counter(MISSES.windowMs);
  const message = (res, status, key, extra = {}) => res.status(status).render('public/message', { msg: key, ...extra });
  const tooMany = (req, res, secs) => { res.set('Retry-After', String(secs)); return message(res, 429, 'too_many'); };

  app.use((req, res, next) => {
    const ip = String(req.socket.remoteAddress || '');
    if (requests.add(ip) > REQUESTS.max) return tooMany(req, res, requests.retryAfter(ip));
    return next();
  });

  app.get('/favicon.ico', (req, res) => res.status(204).end());
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/', (req, res) => {
    if (req.query.id === undefined) return res.render('public/index', { error: false, value: '' });
    const id = String(req.query.id).trim();
    if (/^\d{1,12}$/.test(id)) return res.redirect(`/${id}`);
    return res.status(400).render('public/index', { error: true, value: id.slice(0, 20) });
  });

  app.get('/:id(\\d{1,12})', async (req, res, next) => {
    try {
      const ip = String(req.socket.remoteAddress || '');
      if (misses.count(ip) >= MISSES.max) return tooMany(req, res, misses.retryAfter(ip));

      const booking = store.bookingCache().bookings.find((b) => b.id === req.params.id);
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
      return res.render('public/charge', {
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
