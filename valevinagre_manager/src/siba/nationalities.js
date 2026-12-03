'use strict';

// Landnamen en nationaliteiten (zoals Smoobu ze in het check-in-formulier toont) -> ISO3-code voor SIBA.
// Hoofdletters en accenten worden genegeerd. De eerste vijf landen komen uit de oude Chrome-plugin / siba-sync
// (inclusief "FRANCAISE", "D", ...); de rest is aangevuld met gangbare Engelse namen.
// Onbekende waarde? Dan weigert de conversie met de waarde in de melding: voeg hem hier toe.

const MAP = {
  FRA: ['FRANCAISE', 'FRANCE', 'FRENCH', 'FRANCAIS'],
  PRT: ['PORTUGAISE', 'PORTUGUESA', 'PORTUGAL', 'PORTUGUESE', 'PORTUGUES'],
  ESP: ['ESPANOLA', 'ESPANA', 'SPAIN', 'SPANISH', 'ESPANOL'],
  DEU: ['D', 'GERMANY', 'DEUTSCH', 'DEUTSCHE', 'DEUTSCHLAND', 'GERMAN'],
  NLD: ['NEDERLANDSE', 'NEDERLANDS', 'NEDERLAND', 'DUTCH', 'NETHERLANDS', 'THE NETHERLANDS', 'HOLLAND'],
  ITA: ['ITALIANA', 'ITALIANO', 'ITALY', 'ITALIAN', 'ITALIA'],
  BEL: ['BELGIUM', 'BELG', 'BELGIAN', 'BELGE', 'BELGIE', 'BELGIQUE', 'BELGISCH', 'BELGISCHE'],
  DNK: ['DANISH', 'DENMARK', 'DANSK'],
  AUT: ['AUSTRIA', 'AUSTRIAN', 'OSTERREICH', 'OSTERREICHISCH'],
  CHE: ['SWITZERLAND', 'SWISS', 'SUISSE', 'SCHWEIZ', 'SVIZZERA'],
  GBR: ['UNITED KINGDOM', 'UK', 'U.K.', 'GREAT BRITAIN', 'BRITISH', 'ENGLAND', 'ENGLISH', 'SCOTLAND', 'SCOTTISH', 'WALES', 'WELSH', 'NORTHERN IRELAND'],
  IRL: ['IRELAND', 'IRISH'],
  LUX: ['LUXEMBOURG', 'LUXEMBOURGISH', 'LUXEMBOURGEOIS'],
  SWE: ['SWEDEN', 'SWEDISH', 'SVERIGE'],
  NOR: ['NORWAY', 'NORWEGIAN', 'NORGE'],
  FIN: ['FINLAND', 'FINNISH', 'SUOMI'],
  ISL: ['ICELAND', 'ICELANDIC'],
  POL: ['POLAND', 'POLISH', 'POLSKA'],
  CZE: ['CZECH REPUBLIC', 'CZECHIA', 'CZECH'],
  SVK: ['SLOVAKIA', 'SLOVAK'],
  HUN: ['HUNGARY', 'HUNGARIAN'],
  ROU: ['ROMANIA', 'ROMANIAN'],
  BGR: ['BULGARIA', 'BULGARIAN'],
  GRC: ['GREECE', 'GREEK'],
  HRV: ['CROATIA', 'CROATIAN'],
  SVN: ['SLOVENIA', 'SLOVENIAN', 'SLOVENE'],
  EST: ['ESTONIA', 'ESTONIAN'],
  LVA: ['LATVIA', 'LATVIAN'],
  LTU: ['LITHUANIA', 'LITHUANIAN'],
  MLT: ['MALTA', 'MALTESE'],
  CYP: ['CYPRUS', 'CYPRIOT'],
  UKR: ['UKRAINE', 'UKRAINIAN'],
  RUS: ['RUSSIA', 'RUSSIAN', 'RUSSIAN FEDERATION'],
  TUR: ['TURKEY', 'TURKISH', 'TURKIYE'],
  SRB: ['SERBIA', 'SERBIAN'],
  USA: ['UNITED STATES', 'UNITED STATES OF AMERICA', 'USA', 'US', 'U.S.A.', 'AMERICAN'],
  CAN: ['CANADA', 'CANADIAN'],
  MEX: ['MEXICO', 'MEXICAN'],
  BRA: ['BRAZIL', 'BRAZILIAN', 'BRASIL', 'BRASILEIRA'],
  ARG: ['ARGENTINA', 'ARGENTINIAN', 'ARGENTINE'],
  AUS: ['AUSTRALIA', 'AUSTRALIAN'],
  NZL: ['NEW ZEALAND', 'NEW ZEALANDER'],
  ZAF: ['SOUTH AFRICA', 'SOUTH AFRICAN'],
  ISR: ['ISRAEL', 'ISRAELI'],
  IND: ['INDIA', 'INDIAN'],
  CHN: ['CHINA', 'CHINESE'],
  JPN: ['JAPAN', 'JAPANESE'],
  KOR: ['SOUTH KOREA', 'KOREA', 'KOREAN'],
  SGP: ['SINGAPORE', 'SINGAPOREAN'],
  ARE: ['UNITED ARAB EMIRATES', 'UAE', 'EMIRATI'],
  MAR: ['MOROCCO', 'MOROCCAN'],
  AGO: ['ANGOLA', 'ANGOLAN'],
};

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();

const LOOKUP = new Map();
for (const [iso, aliases] of Object.entries(MAP)) {
  LOOKUP.set(iso, iso); // een ISO3-code zelf is ook goed
  for (const a of aliases) LOOKUP.set(norm(a), iso);
}

class Unsupported extends Error {}

function toIso3(value, label) {
  const v = norm(value);
  if (!v) return '';
  const iso = LOOKUP.get(v);
  if (!iso) throw new Unsupported(`${label} “${String(value).trim()}” is nog niet bekend voor SIBA (voeg toe in src/siba/nationalities.js)`);
  return iso;
}

// SIBA-documenttype. Alleen paspoort ("P") is bevestigd (de oude plugin stuurde altijd "P"); andere types bewust
// niet raden: voeg ze toe zodra de juiste SIBA-code bekend is.
const DOC_TYPES = { PASSPORT: 'P', PASPOORT: 'P', PASSEPORT: 'P', PASAPORTE: 'P' };

function docType(value) {
  const code = DOC_TYPES[norm(value)];
  if (!code) throw new Unsupported(`Documenttype “${String(value || '').trim()}” is nog niet bekend voor SIBA (alleen paspoort is bevestigd; voeg toe in src/siba/nationalities.js)`);
  return code;
}

module.exports = { toIso3, docType, Unsupported };
