'use strict';

// Geheugenbewaking: Home Assistant draait vaak op een Raspberry Pi met weinig RAM. Een Chromium (plus Xvfb en x11vnc)
// erbovenop kan het hele systeem laten vastlopen (swap-thrashing). Daarom starten we de browser niet bij te weinig
// vrij geheugen, en stoppen we hem zelf als het tijdens het gebruik kritiek wordt.
//
// /proc/meminfo is binnen de container die van de host (zelfde kernel), dus dit is het geheugen van het hele systeem.

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const DEFAULT_MIN_MB = 400; // te weinig om een browser te starten
const CRITICAL_MB = 100;    // tijdens gebruik: onder deze waarde de browser stoppen

// Vrij geheugen in MB, of null als dat niet te bepalen is (dan blokkeren we niets).
function availableMb() {
  try {
    const m = /^MemAvailable:\s+(\d+)\s+kB/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch {
    return null;
  }
}

// Instelling van de add-on (Home Assistant schrijft die in /data/options.json). 0 = bewaking uit.
function minMb() {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(store.DATA_DIR, 'options.json'), 'utf8'));
    const n = Number(o.min_free_memory_mb);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  } catch { /* geen opties: standaardwaarde */ }
  return DEFAULT_MIN_MB;
}

function status() {
  const available = availableMb();
  const min = minMb();
  return { available, min, ok: min === 0 || available === null || available >= min };
}

// Melding als er te weinig geheugen is, anders null.
function shortage() {
  const s = status();
  if (s.ok) return null;
  return `Te weinig vrij geheugen voor de browser: ${s.available} MB vrij, ${s.min} MB nodig. `
    + 'Stop eerst apps die je niet gebruikt (Instellingen → Apps) of start Home Assistant opnieuw en probeer het dan nog eens. '
    + 'Wil je het toch proberen, zet dan de add-on-optie "min_free_memory_mb" op 0.';
}

// Controleert elke paar seconden of het geheugen niet kritiek wordt; roept dan onCritical(vrijMb) één keer aan.
// Geeft een functie terug om de bewaking te stoppen.
function watch(onCritical, every = 5000) {
  const timer = setInterval(() => {
    const available = availableMb();
    if (minMb() > 0 && available !== null && available < CRITICAL_MB) {
      clearInterval(timer);
      onCritical(available);
    }
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { availableMb, status, shortage, watch, CRITICAL_MB };
