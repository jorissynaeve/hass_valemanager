'use strict';

// QR-codes voor het gastenportaal, als SVG op de server getekend (geen script of externe dienst nodig; de CSP van de publieke
// pagina's staat geen inline-stijlen toe, dus de SVG gebruikt alleen attributen).

const qrcode = require('qrcode-generator');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// text -> '<svg …>' (zwart op wit, met stille zone van 4 modules)
function svg(text, label = '') {
  const qr = qrcode(0, 'M'); // type 0 = kleinste die past
  qr.addData(String(text), 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const size = n + quiet * 2;
  let path = '';
  for (let r = 0; r < n; r += 1) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c += 1; continue; }
      const start = c;
      while (c < n && qr.isDark(r, c)) c += 1;
      path += `M${start + quiet} ${r + quiet}h${c - start}v1h-${c - start}z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

// WiFi-QR volgens de gangbare notatie van Android en iOS: WIFI:T:WPA;S:<naam>;P:<wachtwoord>;;
// In naam en wachtwoord worden \ ; , : " met een backslash beschermd.
const wifiEscape = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');

function wifiPayload({ ssid, password, security }) {
  const t = security === 'nopass' ? 'nopass' : security === 'WEP' ? 'WEP' : 'WPA';
  const p = t === 'nopass' ? '' : `P:${wifiEscape(password)};`;
  return `WIFI:T:${t};S:${wifiEscape(ssid)};${p};`;
}

module.exports = { svg, wifiPayload, wifiEscape };
