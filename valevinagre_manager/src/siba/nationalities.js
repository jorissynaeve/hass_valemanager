'use strict';

// Landnamen en nationaliteiten (zoals Smoobu ze in het check-in-formulier toont) -> ISO3-code voor SIBA.
// Hoofdletters en accenten worden genegeerd. De eerste vijf landen komen uit de oude Chrome-plugin / siba-sync
// (inclusief "FRANCAISE", "D", ...); de rest is aangevuld met gangbare Engelse namen.
// Onbekende waarde? Dan weigert de conversie met de waarde in de melding: voeg hem hier toe.

const MAP = {
  FRA: ['FRANCAISE', 'FRANCE', 'FRENCH', 'FRANCAIS'],
  PRT: ['PORTUGAISE', 'PORTUGUESA', 'PORTUGAL', 'PORTUGUESE', 'PORTUGUES'],
  ESP: ['ESPANOLA', 'ESPANA', 'SPAIN', 'SPANISH', 'ESPANOL'],
  D: ['DEU', 'GERMANY', 'DEUTSCH', 'DEUTSCHE', 'DEUTSCHLAND', 'GERMAN'], // SIBA gebruikt voor Duitsland 'D', niet 'DEU'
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

const store = require('../store');
const { Problem } = require('./problem');
const { CODES } = require('./countries');

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();

const LOOKUP = new Map();
for (const [iso, aliases] of Object.entries(MAP)) {
  LOOKUP.set(iso, iso); // een ISO3-code zelf is ook goed
  for (const a of aliases) LOOKUP.set(norm(a), iso);
}

// Eigen vertalingen die je zelf toevoegt (instellingen): { country: { 'DUTCH CITIZEN': 'NLD' }, doctype: { 'ID CARD': 'BI' } }
const custom = (type) => store.settings().sibaAliases?.[type] || {};

function toIso3(value, label) {
  const v = norm(value);
  if (!v) return '';
  const iso = custom('country')[v] || LOOKUP.get(v);
  if (iso && !CODES.has(iso)) throw new Problem(`${label} “${String(value).trim()}”: de code ${iso} staat niet in de landenlijst van SIBA`, 'country', String(value).trim());
  if (!iso) throw new Problem(`${label} “${String(value).trim()}” is nog niet bekend voor SIBA`, 'country', String(value).trim());
  return iso;
}

// SIBA-documenttypes (officiële documentatie): P = paspoort, B = Bilhete de Identidade (identiteitskaart), O = ander document.
// Onbekende waarden uit Smoobu worden niet geraden: die kun je zelf vertalen (de oude plugin stuurde altijd "P").
const DOC_TYPES = {
  PASSPORT: 'P', PASPOORT: 'P', PASSEPORT: 'P', PASAPORTE: 'P', REISPASS: 'P',
  'ID CARD': 'B', 'IDENTITY CARD': 'B', 'NATIONAL ID': 'B', 'NATIONAL ID CARD': 'B', IDENTITEITSKAART: 'B', 'CARTE D IDENTITE': 'B', PERSONALAUSWEIS: 'B', 'BILHETE DE IDENTIDADE': 'B',
  OTHER: 'O', ANDERE: 'O', OVERIGE: 'O', 'DRIVING LICENCE': 'O', 'DRIVING LICENSE': 'O', 'DRIVERS LICENSE': 'O', RIJBEWIJS: 'O',
};

const SIBA_DOC_CODES = ['P', 'B', 'O'];

function docType(value) {
  const v = norm(value);
  const mine = custom('doctype')[v];
  const shown = String(value || '').trim();
  // Een eigen vertaling met een andere code dan P/B/O (bv. uit een eerdere versie) wordt door SIBA afgewezen met fout 15
  if (mine && !SIBA_DOC_CODES.includes(mine)) throw new Problem(`Documenttype “${shown}”: je eigen vertaling naar “${mine}” is geen geldige SIBA-code (alleen P, B of O)`, 'doctype', shown);
  const code = mine || DOC_TYPES[v];
  if (!code) throw new Problem(`Documenttype “${shown}” is nog niet bekend voor SIBA (P = paspoort, B = identiteitskaart, O = ander document)`, 'doctype', shown);
  return code;
}

// ---- eigen vertalingen beheren ----
const KNOWN_CODES = [...CODES].sort();

function addAlias(type, value, code) {
  if (!['country', 'doctype'].includes(type)) throw new Error('Onbekend type');
  const key = norm(value);
  let c = String(code || '').trim().toUpperCase();
  if (type === 'country' && c === 'DEU') c = 'D'; // Duitsland heet bij SIBA 'D'
  if (!key) throw new Error('Geen waarde');
  if (type === 'country' && !CODES.has(c)) throw new Error(`“${c}” staat niet in de landenlijst van SIBA. Gebruik de ICAO-landcode, bv. NLD, BEL, FRA (Duitsland is D).`);
  if (type === 'doctype' && !SIBA_DOC_CODES.includes(c)) throw new Error('SIBA kent alleen P (paspoort), B (identiteitskaart) en O (ander document)');
  const settings = store.settings();
  const aliases = { country: {}, doctype: {}, ...(settings.sibaAliases || {}) };
  aliases[type] = { ...aliases[type], [key]: c };
  store.saveSettings({ ...settings, sibaAliases: aliases });
}

function removeAlias(type, key) {
  const settings = store.settings();
  const cur = settings.sibaAliases?.[type];
  if (!cur || !(key in cur)) return;
  const next = { ...cur };
  delete next[key];
  store.saveSettings({ ...settings, sibaAliases: { ...settings.sibaAliases, [type]: next } });
}

const aliases = () => ({ country: custom('country'), doctype: custom('doctype') });

module.exports = { toIso3, docType, addAlias, removeAlias, aliases, KNOWN_CODES };
