'use strict';

// Terug naar de pagina waar je vandaan kwam: alleen eigen, relatieve paden (geen open redirect).
const SAFE = /^[/][A-Za-z0-9_/?=&%.-]*$/;

function backTarget(value, fallback) {
  const back = String(value || '');
  return SAFE.test(back) && !back.startsWith('//') ? back : fallback;
}

module.exports = { backTarget };
