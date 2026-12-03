// noVNC-client voor de Smoobu-login. Alle paden zijn relatief aan de ingress-prefix (data-base), zodat het ook achter Home Assistant werkt.
import RFB from '../vendor/novnc/core/rfb.js';

const el = document.getElementById('vnc');
const status = document.getElementById('vnc-status');
const base = el.dataset.base || '';
const proto = location.protocol === 'https:' ? 'wss' : 'ws';

const rfb = new RFB(el, `${proto}://${location.host}${base}/smoobu/login/ws`, { wsProtocols: ['binary'] });
rfb.scaleViewport = true;   // venster van 1280x800 schaalt mee met de kaart
rfb.clipViewport = false;
rfb.focusOnClick = true;

rfb.addEventListener('connect', () => { status.textContent = 'Verbonden. Klik in het venster om te typen.'; });
rfb.addEventListener('disconnect', (e) => {
  status.textContent = e.detail.clean ? 'Verbinding gesloten.' : 'Verbinding verbroken. Laad de pagina opnieuw of start de browser opnieuw.';
});

// Toetsenbord-hulp voor telefoon/tablet, en voor plakken van tekst.
const KEY = { Tab: 0xff09, Enter: 0xff0d };
const press = (keysym) => rfb.sendKey(keysym, null);
const typeText = (text) => {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    press(cp === 10 ? KEY.Enter : cp === 9 ? KEY.Tab : cp < 0x100 ? cp : 0x01000000 + cp);
  }
};

const input = document.getElementById('vnc-text');
const send = () => { typeText(input.value); input.value = ''; rfb.focus(); };
document.getElementById('vnc-send').addEventListener('click', send);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
document.getElementById('vnc-tab').addEventListener('click', () => { press(KEY.Tab); rfb.focus(); });
document.getElementById('vnc-enter').addEventListener('click', () => { press(KEY.Enter); rfb.focus(); });
