'use strict';

// Resultaat van een actie (bv. "in wachtrij zetten") even onthouden, zodat de pagina na de redirect een gedetailleerde
// melding kan tonen. Bewust alleen in het geheugen: het gaat om een kort bericht voor één gebruiker.

const TTL_MS = 15 * 60_000;
const items = new Map();

function put(value) {
  const now = Date.now();
  for (const [k, v] of items) if (now - v.at > TTL_MS) items.delete(k);
  if (items.size > 50) items.delete(items.keys().next().value);
  const token = Math.random().toString(36).slice(2, 10);
  items.set(token, { at: now, value });
  return token;
}

const get = (token) => items.get(String(token || ''))?.value || null;

module.exports = { put, get };
