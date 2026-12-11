'use strict';

// Beheer per accommodatie: welk huis (van Huisconfig) erbij hoort en het publieke adres van de Home Assistant van dat huis (tegels op Home).
// Het publieke adres van het gastenportaal staat bij Portaal.

const router = require('express').Router();
const store = require('../store');
const charge = require('../charge');

const back = (req, res, msg, err = false) => res.redirect(`${req.base}/laden?${err ? 'err' : 'msg'}=${encodeURIComponent(msg)}`);

router.get('/', async (req, res) => {
  let dir = null;
  let dirError = '';
  try { dir = await charge.directory(); } catch (err) { dirError = err.message; }
  const cfg = charge.config();
  res.render('laden/index', {
    title: 'Huizen',
    dir, dirError,
    apartments: store.bookingCache().apartments,
    houses: cfg.houses,
    haUrls: cfg.haUrls,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

router.post('/', async (req, res) => {
  const cfg = charge.config();

  // Koppeling accommodatie → huis: alleen aanpassen als de lijst met huizen op te halen was.
  let houses = cfg.houses;
  if (req.body.hasHouses === '1') {
    let dir;
    try { dir = await charge.directory(); } catch (err) { return back(req, res, err.message, true); }
    const known = new Set(dir.houses.map((h) => String(h.id)));
    houses = {};
    for (const a of store.bookingCache().apartments) {
      const v = String(req.body[`house_${a.id}`] ?? 'none');
      if (!v.startsWith('h:')) continue;       // 'none': niet gekoppeld
      const id = v.slice(2);
      if (known.has(id)) houses[String(a.id)] = id;
    }
  }

  // Adres van de Home Assistant per accommodatie: leeg = geen tegel op Home. Een ongeldig adres weigeren we, zonder iets te bewaren.
  const haUrls = {};
  for (const a of store.bookingCache().apartments) {
    const url = charge.normalizeHaUrl(req.body[`ha_${a.id}`]);
    if (url === null) return back(req, res, `Ongeldig adres voor ${a.name}: gebruik een adres als https://huis.voorbeeld.be.`, true);
    if (url) haUrls[String(a.id)] = url;
  }

  charge.saveConfig({ ...cfg, houses, haUrls });
  return back(req, res, 'Opgeslagen.');
});

module.exports = router;
