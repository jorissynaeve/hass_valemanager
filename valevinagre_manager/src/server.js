'use strict';

const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const express = require('express');
const { WebSocketServer } = require('ws');
const store = require('./store');
const dates = require('./dates');
const api = require('./smoobuApi');
const web = require('./web');
const bookings = require('./bookings');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.disable('x-powered-by');

// Achter Home Assistant ingress komt alles van de Supervisor (172.30.32.2). Buiten ingress (docker run lokaal) zet je INGRESS_ONLY=0.
const INGRESS_ONLY = process.env.INGRESS_ONLY === '1';
const ALLOWED_IPS = new Set(['172.30.32.2', '127.0.0.1', '::1']);
const allowedIp = (ip) => !INGRESS_ONLY || ALLOWED_IPS.has(String(ip || '').replace(/^::ffff:/, ''));

app.use((req, res, next) => (allowedIp(req.socket.remoteAddress) ? next() : res.status(403).send('Alleen bereikbaar via Home Assistant.')));

// Prefix van ingress ('/api/hassio_ingress/<token>'): alle links in de pagina's worden hiermee gemaakt.
const BASE_RE = /^\/[A-Za-z0-9_\-/]*$/;
app.use((req, res, next) => {
  const h = String(req.get('X-Ingress-Path') || '').replace(/\/+$/, '');
  req.base = BASE_RE.test(h) ? h : '';
  res.locals.base = req.base;
  res.locals.url = (p) => req.base + p;
  next();
});

app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders(res, filePath) {
    res.setHeader('Cache-Control', /\.(woff2|png)$/i.test(filePath) ? 'public, max-age=86400' : 'no-cache');
  },
}));
// noVNC-client (ES-modules) rechtstreeks uit het npm-pakket
app.use('/vendor/novnc', express.static(path.join(__dirname, '..', 'node_modules', '@novnc', 'novnc'), { maxAge: '1d' }));

// Configuratie is één menu-item; de onderdelen staan als tabs bovenaan hun pagina's (de adressen zelf blijven /portal, /laden en /smoobu).
const CONFIG_TABS = [
  { href: '/portal', label: 'Portaal', key: 'portal' },
  { href: '/laden', label: 'Huizen', key: 'laden' },
  { href: '/smoobu', label: 'Smoobu', key: 'smoobu' },
];
const NAV = [
  { href: '/', label: 'Home', key: 'home' },
  { href: '/bookings', label: 'Boekingen', key: 'bookings' },
  { href: '/siba', label: 'SIBA', key: 'siba' },
  { href: CONFIG_TABS[0].href, label: 'Configuratie', key: 'config', match: CONFIG_TABS.map((t) => t.key) },
];
app.use((req, res, next) => {
  // Rood bolletje bij SIBA: boekingen die nog doorgestuurd moeten worden (alleen voor echte pagina's, niet voor assets)
  const toSend = bookings.toSend(bookings.all(), dates.today()).length;
  res.locals.queueToken = String(req.query.r || '');
  res.locals.queueResult = require('./flash').get(req.query.r);
  res.locals.queueGrouped = res.locals.queueResult ? require('./queue').group(res.locals.queueResult.failed) : null;
  res.locals.queueCount = Object.keys(store.queue()).length;
  res.locals.nav = NAV.map((n) => ({ ...n, badge: n.key === 'siba' ? toSend : 0 }));
  res.locals.current = req.path.split('/')[1] || 'home';
  res.locals.configTabs = CONFIG_TABS.some((t) => t.key === res.locals.current) ? CONFIG_TABS : null;
  res.locals.fmtDate = dates.formatDate;
  res.locals.fmtMoney = dates.formatMoney;
  res.locals.fmtDateTime = dates.formatDateTime;
  res.locals.fmtAgo = dates.formatAgo;
  res.locals.fmtMonth = dates.monthLabel;
  next();
});

app.get('/favicon.ico', (req, res) => res.status(204).end());
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/', require('./routes/home'));
app.use('/bookings', require('./routes/bookings'));
app.use('/siba', require('./routes/siba'));
app.use('/portal', require('./routes/portal'));
app.use('/laden', require('./routes/laden'));
app.use('/smoobu', require('./routes/smoobu'));

app.use((req, res) => res.status(404).render('404', { title: 'Niet gevonden' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).send('Er ging iets mis.');
});

// ---------------------------------------------------------------- websocket-brug naar x11vnc (voor noVNC op de loginpagina)
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => (protocols.has('binary') ? 'binary' : false) });

server.on('upgrade', (req, socket, head) => {
  const ok = allowedIp(req.socket.remoteAddress) && /\/smoobu\/login\/ws$/.test(req.url.split('?')[0]) && web.isLoggingIn();
  if (!ok) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const vnc = net.connect(web.VNC_PORT, '127.0.0.1');
    vnc.on('data', (d) => ws.readyState === ws.OPEN && ws.send(d));
    vnc.on('close', () => ws.close());
    vnc.on('error', () => ws.close());
    ws.on('message', (d) => vnc.writable && vnc.write(d));
    ws.on('close', () => vnc.destroy());
    ws.on('error', () => vnc.destroy());
  });
});

// ---------------------------------------------------------------- gastenportaal en laadpagina (aparte poort, los van de beheer-UI)
// De poort staat in config.yaml onder 'ports'; zonder doorverwijzing in de router blijft hij intern.
const publicPort = Number(process.env.PUBLIC_PORT) || 8100;
require('./public').createApp().listen(publicPort, () => console.log(`[vv-manager] publiek gastenportaal en laadpagina op poort ${publicPort}`));

// ---------------------------------------------------------------- start
const port = Number(process.env.PORT) || 8099;
server.listen(port, () => {
  require('./sender').recover(); // wat halverwege het versturen stond, is onzeker
  console.log(`[vv-manager] luistert op poort ${port} (data: ${store.DATA_DIR})`);
  const refresh = () => { if (api.credentials()) api.refreshBookings().then((r) => console.log('[vv-manager] boekingen:', r.ok ? `${r.count} opgehaald` : r.error)); };
  const cache = store.bookingCache();
  if (!cache.fetchedAt || Date.now() - new Date(cache.fetchedAt) > 10 * 60_000) refresh();
  setInterval(refresh, 15 * 60_000).unref();
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => { await web.cancelLogin().catch(() => {}); process.exit(0); });
}
