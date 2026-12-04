'use strict';

// Beheer van de publieke laadpagina: welk huis (van Huisconfig) bij welke accommodatie hoort, en het publieke adres.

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
    title: 'Laden',
    dir, dirError,
    apartments: store.bookingCache().apartments,
    houses: cfg.houses, publicUrl: cfg.publicUrl,
    publicPort: Number(process.env.PUBLIC_PORT) || 8100,
    msg: String(req.query.msg || ''), err: String(req.query.err || ''),
  });
});

router.post('/', async (req, res) => {
  const cfg = charge.config();

  // Publiek adres: leeg of een http(s)-adres zonder slot-schuine-streep.
  const raw = String(req.body.publicUrl || '').trim().replace(/\/+$/, '');
  if (raw && !/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(raw)) return back(req, res, 'Het publieke adres moet met http:// of https:// beginnen.', true);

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

  charge.saveConfig({ houses, publicUrl: raw });
  return back(req, res, 'Opgeslagen.');
});

module.exports = router;
