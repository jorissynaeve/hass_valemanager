'use strict';

// Smoobu-webapp via een bewaard Chromium-profiel (/data/chrome-profile). Nodig voor wat de officiële API niet geeft:
// de check-in-gegevens (SIBA) van de gasten.
//
// Smoobu's login heeft reCAPTCHA/bot-detectie. Daarom loggen we niet zelf in: de gebruiker logt in een gewone,
// niet-geautomatiseerde Chromium in (zichtbaar in de add-on via noVNC). Daarna sturen we diezelfde (gewone) Chromium met hetzelfde profiel aan voor het ophalen.

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');
const store = require('./store');
const dates = require('./dates');
const memory = require('./memory');
const { parseCheckin } = require('./checkin');

const BASE = 'https://login.smoobu.com';
const CHROMIUM = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const DISPLAY = ':99';
const VNC_PORT = 5900;
const CDP_PORT = 9222; // alleen op 127.0.0.1; Chromium bindt de debugpoort nooit aan andere interfaces
const SCREEN = { width: 1280, height: 800 };
// Zuinig: de add-on draait vaak op een Pi met weinig RAM. Alleen dingen uit die voor de login/het ophalen niet nodig zijn.
// (Geen headless-modus en geen automatiseringsvlaggen: zie de uitleg bij Xvfb hieronder.)
const CHROMIUM_ARGS = [
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--renderer-process-limit=2', '--js-flags=--max-old-space-size=256',
  '--disk-cache-size=33554432', '--media-cache-size=1',
  '--disable-extensions', '--disable-sync', '--disable-default-apps', '--disable-component-update',
  '--disable-background-networking', '--disable-breakpad', '--metrics-recording-only', '--no-pings', '--mute-audio',
  '--disable-features=OptimizationGuideModelDownloading,OptimizationHints,OptimizationGuideOnDeviceModel,Translate,MediaRouter,AutofillServerCommunication',
];

class SessionExpired extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setWeb(patch) {
  store.saveWeb({ ...store.web(), ...patch });
}

function clearProfileLocks() {
  // Het slot bevat de hostnaam van de container; die verandert bij elke herstart.
  fs.mkdirSync(store.PROFILE_DIR, { recursive: true });
  for (const n of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) fs.rmSync(path.join(store.PROFILE_DIR, n), { force: true });
}

// ---------------------------------------------------------------- één gebruiker van de browser tegelijk
let busy = null; // 'login' | 'refresh' | 'check' | null

const isSmoobuCookie = (c) => /(^|\.)smoobu\.com$/.test(String(c.domain || '').replace(/^\./, ''));

// ---------------------------------------------------------------- virtueel scherm (Xvfb)
// Eén Xvfb voor zowel de zichtbare login als het ophalen. Geen headless-modus: Smoobu (Cloudflare) wijst
// 'HeadlessChrome' / navigator.webdriver af, ook met geldige cookies. Een gewone Chromium op Xvfb is niet te onderscheiden
// van de browser waarin je inlogde.
let xvfb = null;

async function ensureXvfb() {
  if (xvfb && xvfb.exitCode === null && !xvfb.signalCode) return;
  fs.rmSync('/tmp/.X11-unix/X99', { force: true });
  fs.rmSync('/tmp/.X99-lock', { force: true });
  xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${SCREEN.width}x${SCREEN.height}x24`, '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'ignore'] });
  if (!await waitFor(() => fs.existsSync('/tmp/.X11-unix/X99'), 8000)) throw new Error('Xvfb start niet.');
}

// Gewone Chromium met het bewaarde profiel. De debugpoort (alleen 127.0.0.1) dient om de browser aan te sturen
// (ophalen) of om aan het eind van de login de cookies uit te lezen; er staan geen automatiseringsvlaggen aan.
function spawnChromium(url) {
  clearProfileLocks();
  return spawn(CHROMIUM, [
    ...CHROMIUM_ARGS, `--user-data-dir=${store.PROFILE_DIR}`, `--window-size=${SCREEN.width},${SCREEN.height}`,
    '--window-position=0,0', '--start-maximized', '--lang=en', '--test-type', `--remote-debugging-port=${CDP_PORT}`, url,
  ], { env: { ...process.env, DISPLAY }, stdio: ['ignore', 'ignore', 'ignore'] });
}

// ---------------------------------------------------------------- sessie voor ophalen/controleren
async function withPage(fn) {
  await ensureXvfb();
  const chrome = spawnChromium('about:blank');
  let browser;
  let lowMem = null;
  // Wordt het geheugen kritiek, dan stoppen we de browser meteen: beter een mislukte ophaalronde dan een vastgelopen Home Assistant.
  const stopWatch = memory.watch((mb) => { lowMem = mb; console.warn(`[web] nog maar ${mb} MB geheugen vrij: browser gestopt`); chrome.kill('SIGKILL'); });
  try {
    if (!await waitFor(() => portOpen(CDP_PORT), 20_000)) throw new Error('Chromium start niet.');
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`, { timeout: 15_000 });
    const ctx = browser.contexts()[0];
    // Sessiecookies (zonder vervaldatum) bewaart Chromium niet in het profiel; daarom houden we zelf een kopie bij.
    const saved = store.cookies();
    if (saved.length) await ctx.addCookies(saved).catch((err) => console.warn('[web] cookies injecteren mislukt:', err.message));
    const page = ctx.pages()[0] || await ctx.newPage();
    const result = await fn(page);
    const fresh = (await ctx.cookies().catch(() => [])).filter(isSmoobuCookie);
    if (fresh.length) store.saveCookies(fresh); // ververst (bv. roterende tokens)
    return result;
  } catch (err) {
    if (lowMem !== null) throw new Error(`Gestopt: nog maar ${lowMem} MB geheugen vrij. De browser is afgesloten om Home Assistant te beschermen.`);
    throw err;
  } finally {
    stopWatch();
    await browser?.close().catch(() => {});
    await stopProc(chrome); // SIGTERM: Chromium sluit netjes af en schrijft het profiel weg
  }
}

// Let op: alleen het pad bekijken. 'https://login.smoobu.com/...' bevat ook '/login' (in de hostnaam).
const onLoginPage = (url) => { try { return /(^|[/])login([/]|$)/.test(new URL(url).pathname); } catch { return false; } };

async function openBookings(page) {
  const expired = () => {
    console.warn(`[web] sessie niet geldig: eindigde op ${page.url()}`);
    return new SessionExpired('Smoobu-sessie verlopen: log opnieuw in.');
  };
  await page.goto(`${BASE}/en/booking`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  if (onLoginPage(page.url())) throw expired();
  try {
    await page.waitForSelector('#gtmLayer', { state: 'attached', timeout: 30_000 });
  } catch (err) {
    if (onLoginPage(page.url())) throw expired();
    console.warn(`[web] geen #gtmLayer op ${page.url()}`);
    throw err;
  }
  return page.getAttribute('#gtmLayer', 'data-user');
}

// fetch binnen de pagina: zelfde cookies en origin als de Smoobu-webapp zelf.
async function pageFetch(page, url, asJson) {
  try {
    return await page.evaluate(async ([u, json]) => {
      const r = await fetch(u, { headers: { Accept: json ? 'application/json' : '*/*' }, redirect: 'manual' });
      if (r.type === 'opaqueredirect') throw new Error('SESSION_EXPIRED');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json ? r.json() : r.text();
    }, [url, asJson]);
  } catch (err) {
    if (String(err.message).includes('SESSION_EXPIRED')) throw new SessionExpired('Smoobu-sessie verlopen: log opnieuw in.');
    throw err;
  }
}

// Alle (actieve) boekingen van de webapp: id -> { link, arrival, departure, name }
async function webIndex(page, userId) {
  const today = dates.today();
  const params = new URLSearchParams({
    'page[size]': '60', sort: '-createdAt',
    'filter[arrivalDate][from]': dates.addDays(today, -730), 'filter[arrivalDate][to]': dates.addDays(today, 730),
    'filter[departureDate][from]': dates.addDays(today, -730), 'filter[departureDate][to]': dates.addDays(today, 730),
    'filter[includeIntersections]': 'true', 'filter[excludeMockedBookings]': 'true', 'filter[statuses][0]': '1',
  });
  const index = new Map();
  let pageNo = 1;
  let pages = 1;
  while (pageNo <= pages) {
    params.set('page[number]', String(pageNo));
    const j = await pageFetch(page, `${BASE}/api/v2/users/${userId}/bookings?${params}`, true);
    for (const b of j.data || []) {
      const a = b.attributes || {};
      index.set(String(b.id), {
        link: a.onlineCheckIn || '',
        arrival: String(a.arrivalDate || '').slice(0, 10),
        departure: String(a.departureDate || '').slice(0, 10),
        name: a.guestName || '',
      });
    }
    pages = j.meta?.totalPages || 1;
    pageNo += 1;
  }
  return index;
}

// '/pt/online-check-in/download-pdf/123' -> '/en/online-check-in/download-text/123'
const textPath = (link) => link.replace(/^\/[a-z]{2}\//, '/en/').replace('/download-pdf/', '/download-text/');

// ---------------------------------------------------------------- status en controle
function check({ skipMemory = false } = {}) {
  if (busy) return Promise.resolve({ ok: false, message: `Bezig met ${busy === 'login' ? 'inloggen' : 'ophalen'}.` });
  const short = skipMemory ? null : memory.shortage();
  if (short) return Promise.resolve({ ok: false, message: short });
  busy = 'check';
  return withPage(async (page) => {
    await openBookings(page);
    setWeb({ status: 'ok', checkedAt: new Date().toISOString(), message: '' });
    return { ok: true };
  }).catch((err) => {
    const expired = err instanceof SessionExpired;
    setWeb({ status: expired ? 'expired' : 'error', checkedAt: new Date().toISOString(), message: err.message });
    return { ok: false, expired, message: err.message };
  }).finally(() => { busy = null; });
}

// ---------------------------------------------------------------- check-in-gegevens ophalen
const job = { running: false, done: 0, total: 0, message: '', error: null, startedAt: null, finishedAt: null };

// ids = lijst boeking-id's (één boeking verversen); zonder ids: alles wat nieuw of recent is.
function refreshCheckins(ids = null) {
  if (busy) return { started: false, message: busy === 'login' ? 'Er loopt een login; rond die eerst af.' : 'Er loopt al een ophaalronde.' };
  const short = memory.shortage();
  if (short) return { started: false, message: short };
  busy = 'refresh';
  Object.assign(job, { running: true, done: 0, total: 0, message: 'Browser starten…', error: null, startedAt: new Date().toISOString(), finishedAt: null });

  (async () => {
    try {
      await withPage(async (page) => {
        job.message = 'Verbinden met Smoobu…';
        const userId = await openBookings(page);
        job.message = 'Boekingenlijst ophalen…';
        const index = await webIndex(page, userId);
        const records = { ...store.checkins() };
        const today = dates.today();
        const recent = (e) => e.departure >= dates.addDays(today, -7) && e.arrival <= dates.addDays(today, 90);

        const todo = [];
        for (const [id, e] of index) {
          if (ids && !ids.includes(id)) continue;
          if (!e.link) {
            records[id] = { ...(records[id] || {}), status: 'nolink', fetchedAt: new Date().toISOString(), arrival: e.arrival, departure: e.departure };
          } else if (ids || !records[id] || records[id].status !== 'ok' || recent(e)) {
            todo.push([id, e]);
          }
        }
        for (const id of ids || []) {
          if (!index.has(id)) records[id] = { status: 'nolink', fetchedAt: new Date().toISOString(), error: 'Boeking niet gevonden in de Smoobu-webapp.' };
        }
        job.total = todo.length;
        let failed = 0;
        for (const [id, e] of todo) {
          job.message = `Check-in ophalen (${job.done + 1}/${todo.length})…`;
          try {
            const raw = await pageFetch(page, BASE + textPath(e.link), false);
            const parsed = parseCheckin(raw);
            records[id] = {
              status: parsed.guests.length ? 'ok' : 'empty', fetchedAt: new Date().toISOString(),
              arrival: parsed.arrival, departure: parsed.departure, guests: parsed.guests, raw, error: null,
            };
          } catch (err) {
            if (err instanceof SessionExpired) throw err;
            failed += 1;
            records[id] = { ...(records[id] || {}), status: records[id]?.status || 'empty', error: err.message, fetchedAt: records[id]?.fetchedAt || null };
          }
          job.done += 1;
          store.saveCheckins(records);
        }
        store.saveCheckins(records);
        job.message = `Klaar: ${todo.length - failed} opgehaald${failed ? `, ${failed} mislukt` : ''}.`;
      });
      setWeb({ status: 'ok', checkedAt: new Date().toISOString(), message: '', lastRefreshAt: new Date().toISOString() });
    } catch (err) {
      const expired = err instanceof SessionExpired;
      job.error = err.message;
      job.message = expired ? 'Sessie verlopen: log opnieuw in.' : `Mislukt: ${err.message}`;
      setWeb({ status: expired ? 'expired' : 'error', checkedAt: new Date().toISOString(), message: err.message });
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      busy = null;
    }
  })();

  return { started: true };
}

// ---------------------------------------------------------------- login in een remote browser (noVNC)
let login = null; // { procs: {vnc, chrome}, startedAt, finishing }
let loginNote = ''; // reden als de login door ons werd afgebroken (te weinig geheugen); tonen op de loginpagina
const LOGIN_MAX_MS = 8 * 60_000; // een vergeten browservenster kost geheugen: na 8 min vanzelf afsluiten

function waitFor(test, ms, step = 150) {
  return (async () => {
    for (let t = 0; t < ms; t += step) { if (await test()) return true; await sleep(step); }
    return false;
  })();
}

const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

function stopProc(p, signal = 'SIGTERM', timeout = 8000) {
  return new Promise((resolve) => {
    if (!p || p.exitCode !== null || p.signalCode) return resolve();
    const t = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.once('exit', () => { clearTimeout(t); resolve(); });
    p.kill(signal);
  });
}

async function startLogin() {
  if (login) return { started: true };
  if (busy) return { started: false, message: 'Er loopt al een ander proces met de browser.' };
  const short = memory.shortage();
  if (short) return { started: false, message: short };
  busy = 'login';
  loginNote = '';
  const procs = {};
  try {
    await ensureXvfb();
    // x11vnc luistert alleen op 127.0.0.1; de buitenwereld bereikt het enkel via onze websocket-brug (achter ingress).
    // -wait/-defer/-nap: het scherm minder vaak bekijken en bijna niets doen als er niets verandert (spaart processor).
    procs.vnc = spawn('x11vnc', ['-display', DISPLAY, '-rfbport', String(VNC_PORT), '-localhost', '-nopw', '-forever', '-shared', '-noxdamage', '-quiet', '-wait', '40', '-defer', '40', '-nap'], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (!await waitFor(() => portOpen(VNC_PORT), 8000)) throw new Error('x11vnc start niet.');
    // Gewone Chromium zonder automatiseringsvlaggen: zo ziet reCAPTCHA geen automatisering.
    procs.chrome = spawnChromium(`${BASE}/en/login`);
    login = { procs, startedAt: new Date().toISOString(), finishing: false };
    procs.chrome.once('exit', () => { if (login && !login.finishing) finishLogin().catch(() => {}); });
    // vergeten venster: vanzelf afsluiten
    login.timer = setTimeout(() => { if (login && !login.finishing) finishLogin().catch(() => {}); }, LOGIN_MAX_MS);
    // wordt het geheugen kritiek, dan breken we de login af (zonder daarna weer een browser te starten) om Home Assistant te beschermen
    login.stopWatch = memory.watch((mb) => {
      console.warn(`[web] nog maar ${mb} MB geheugen vrij: login afgebroken`);
      loginNote = `Login afgebroken: er was nog maar ${mb} MB geheugen vrij. De browser is afgesloten om Home Assistant te beschermen. Stop apps die je niet gebruikt en probeer het opnieuw.`;
      teardownLogin('SIGKILL').catch(() => {});
    });
    return { started: true };
  } catch (err) {
    await Promise.all([stopProc(procs.chrome), stopProc(procs.vnc)]);
    busy = null;
    return { started: false, message: err.message };
  }
}

async function teardownLogin(signal = 'SIGTERM') {
  if (login) {
    clearTimeout(login.timer);
    login.stopWatch?.();
    login.finishing = true;
    await stopProc(login.procs.chrome, signal);   // SIGTERM: Chromium sluit netjes af
    await stopProc(login.procs.vnc, signal);
  }
  login = null;
  if (busy === 'login') busy = null;
}

async function captureCookies() {
  let browser;
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`, { timeout: 8000 });
    const all = await browser.contexts()[0].cookies();
    const cookies = all.filter(isSmoobuCookie);
    const session = cookies.filter((c) => !(c.expires > 0)).length;
    console.log(`[web] login: ${cookies.length} Smoobu-cookies (${session} sessiecookies): ${cookies.map((c) => c.name).join(', ')}`);
    if (cookies.length) store.saveCookies(cookies);
    return { count: cookies.length, session };
  } catch (err) {
    console.warn('[web] cookies uitlezen mislukt:', err.message);
    return null;
  } finally {
    await browser?.close().catch(() => {});
  }
}

// Cookies uit de login-browser overnemen, de browser afsluiten en controleren of de sessie werkt.
async function finishLogin() {
  if (!login) return check();
  login.finishing = true;
  const info = await captureCookies();
  await teardownLogin();
  const result = await check({ skipMemory: true }); // de login-browser is net gesloten; de cookies zijn al bewaard
  if (!result.ok) {
    const detail = info ? ` (${info.count} Smoobu-cookies ontvangen)` : ' (cookies uitlezen uit de browser mislukte)';
    result.message = `${result.message}${detail}`;
    setWeb({ message: result.message });
  }
  return result;
}

async function cancelLogin() {
  await teardownLogin();
}

module.exports = {
  SessionExpired, VNC_PORT,
  check, refreshCheckins, job,
  startLogin, finishLogin, cancelLogin,
  isLoggingIn: () => !!login && !login.finishing,
  isBusy: () => busy,
  loginNote: () => loginNote,
  // Voor de beheer-UI: kan de browser momenteel gebruikt worden?
};
