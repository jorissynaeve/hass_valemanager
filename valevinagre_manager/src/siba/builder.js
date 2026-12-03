'use strict';

// Check-in-gegevens van een boeking -> SIBA-bestand (XML "MovimentoBAL", boletins de alojamento).
// Port van siba-sync/siba_sync/builder.py. Er wordt hier niets verstuurd; dit is alleen de conversie.

const config = require('./config');
const { toIso3, docType } = require('./nationalities');
const { Problem } = require('./problem');
const { SIBA_FIELDS } = require('../checkin');

const escapeXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pad = (n) => String(n).padStart(2, '0');

const realDate = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// Een veelvoorkomende vergissing herkennen en als voorstel teruggeven (dd.mm.jjjj), of '' als er niets te raden valt:
//   '11/28/1983' -> '28.11.1983' (maand/dag verwisseld)
//   '180996' -> '18.09.1996'   '18091996' -> '18.09.1996'   '18.09.96' -> '18.09.1996'   '19960918' -> '18.09.1996'
function suggestDate(text, birth = true) {
  const t = String(text || '').trim();
  const candidates = [];
  let x;
  if ((x = /^(\d{2})(\d{2})(\d{2})$/.exec(t))) candidates.push([x[1], x[2], x[3]]);
  if ((x = /^(\d{2})(\d{2})(\d{4})$/.exec(t))) candidates.push([x[1], x[2], x[3]]);
  if ((x = /^((?:19|20)\d{2})(\d{2})(\d{2})$/.exec(t))) candidates.push([x[3], x[2], x[1]]);
  if ((x = /^(\d{1,2})[.\-/ ](\d{1,2})[.\-/ ](\d{2})$/.exec(t))) candidates.push([x[1], x[2], x[3]]);
  // Amerikaanse schrijfwijze (maand/dag/jaar): dag en maand verwisselen
  if ((x = /^(\d{1,2})[.\-/ ](\d{1,2})[.\-/ ](\d{4}|\d{2})$/.exec(t))) candidates.push([x[2], x[1], x[3]]);
  // jaar eerst: 1983/11/28 of 1983.11.28
  if ((x = /^((?:19|20)\d{2})[.\-/ ](\d{1,2})[.\-/ ](\d{1,2})$/.exec(t))) candidates.push([x[3], x[2], x[1]]);
  for (const [d, m, yRaw] of candidates) {
    let y = yRaw;
    if (y.length === 2) {
      const yy = Number(y);
      y = String(birth && yy > new Date().getFullYear() % 100 ? 1900 + yy : 2000 + yy);
    }
    if (realDate(Number(y), Number(m), Number(d))) return `${pad(d)}.${pad(m)}.${y}`;
  }
  return '';
}

// '12.12.2026', '12-12-2026', '12/12/2026' of '2026-12-12' -> '2026-12-12T00:00:00'
// meta = { guest, key } zodat een fout weet welk veld te corrigeren is.
function sibaDate(s, label, meta = {}) {
  const text = String(s || '').trim();
  const birth = meta.key === 'date of birth';
  const fail = (why) => new Problem(`${label}: ${why} “${text}”`, 'date', text, { ...meta, label, suggestion: suggestDate(text, birth) });
  let y; let m; let d;
  let x = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/.exec(text);
  if (x) { [, d, m, y] = x; }
  else if ((x = /^(\d{4})-(\d{2})-(\d{2})/.exec(text))) { [, y, m, d] = x; }
  else throw fail('ongeldige datum');
  if (!realDate(Number(y), Number(m), Number(d))) throw fail('deze datum bestaat niet');
  if (birth && (Number(y) < 1900 || `${y}-${pad(m)}-${pad(d)}` > localStamp().slice(0, 10))) throw fail('onwaarschijnlijke geboortedatum');
  return `${y}-${pad(m)}-${pad(d)}T00:00:00`;
}

const isoDay = (sibaStamp) => sibaStamp.slice(0, 10);

function localStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const get = (guest, key) => (guest.find(([k]) => k.toLowerCase() === key)?.[1] || '').trim();

// booking: { id, arrival, departure } (ISO-datums uit Smoobu); record: opgeslagen check-in ({ arrival, departure, guests }).
// -> { xml, warnings: [] }   of gooit een Problem met een leesbare melding.
function build(booking, record) {
  const guests = record?.guests || [];
  if (!guests.length) throw new Problem('Check-in nog niet ingevuld (geen gasten)', 'missing');

  const warnings = [];
  const arrival = sibaDate(record.arrival || booking.arrival, 'Aankomst', { guest: -1, key: 'arrival' });
  const departure = sibaDate(record.departure || booking.departure, 'Vertrek', { guest: -1, key: 'departure' });
  if (booking.arrival && isoDay(arrival) !== booking.arrival) warnings.push(`Aankomst in het check-in-formulier (${isoDay(arrival)}) wijkt af van de boeking (${booking.arrival})`);
  if (booking.departure && isoDay(departure) !== booking.departure) warnings.push(`Vertrek in het check-in-formulier (${isoDay(departure)}) wijkt af van de boeking (${booking.departure})`);
  if (isoDay(departure) < isoDay(arrival)) throw new Problem('Vertrek ligt vóór aankomst', 'date', '', { guest: -1, key: 'departure', label: 'Vertrek' });

  // Ontbrekende SIBA-velden van alle gasten in één keer melden, zodat je ze samen kunt aanvullen
  const gaps = [];
  guests.forEach((g, i) => {
    const fields = SIBA_FIELDS.filter(([k]) => !get(g, k)).map(([k, label]) => ({ guest: i, key: k, label }));
    if (fields.length) gaps.push({ who: i === 0 ? 'Hoofdgast' : `Gast ${i + 1}`, fields });
  });
  if (gaps.length) {
    throw new Problem(gaps.map((x) => `${x.who}: ontbreekt ${x.fields.map((f) => f.label).join(', ')}`).join('; '), 'missing', '', { fields: gaps.flatMap((x) => x.fields) });
  }

  const rows = guests.map((g, i) => {
    const who = i === 0 ? 'Hoofdgast' : `Gast ${i + 1}`;
    try {
      // Zoals in de plugin: het enige 'Country'-veld geldt voor documentland en residentie.
      const country = toIso3(get(g, 'country'), 'Land');
      return {
        last: get(g, 'last name'), first: get(g, 'first name'),
        nationality: toIso3(get(g, 'nationality'), 'Nationaliteit'),
        birth: sibaDate(get(g, 'date of birth'), 'Geboortedatum', { guest: i, key: 'date of birth' }),
        docNumber: get(g, 'document number'), docType: docType(get(g, 'document type')),
        country, city: get(g, 'city'),
      };
    } catch (e) {
      throw e instanceof Problem ? e.prefixed(who, i) : e;
    }
  });

  const e = escapeXml;
  const x = ['<?xml version="1.0" encoding="UTF-8"?>', '<MovimentoBAL xmlns="http://sef.pt/BAws">',
    '  <Unidade_Hoteleira>',
    `    <Codigo_Unidade_Hoteleira>${e(config.NIPC)}</Codigo_Unidade_Hoteleira>`,
    `    <Estabelecimento>${e(config.ESTAB_XML)}</Estabelecimento>`];
  for (const k of ['Nome', 'Abreviatura', 'Morada', 'Localidade', 'Codigo_Postal', 'Zona_Postal', 'Telefone', 'Fax', 'Nome_Contacto', 'Email_Contacto']) {
    x.push(`    <${k}>${e(config.UNIT[k])}</${k}>`);
  }
  x.push('  </Unidade_Hoteleira>');
  for (const r of rows) {
    x.push('  <Boletim_Alojamento>',
      `    <Apelido>${e(r.last)}</Apelido>`,
      `    <Nome>${e(r.first)}</Nome>`,
      `    <Nacionalidade>${r.nationality}</Nacionalidade>`,
      `    <Data_Nascimento>${r.birth}</Data_Nascimento>`,
      `    <Documento_Identificacao>${e(r.docNumber)}</Documento_Identificacao>`,
      `    <Pais_Emissor_Documento>${r.country}</Pais_Emissor_Documento>`,
      `    <Tipo_Documento>${r.docType}</Tipo_Documento>`,
      `    <Data_Entrada>${arrival}</Data_Entrada>`,
      `    <Data_Saida>${departure}</Data_Saida>`,
      `    <Pais_Residencia_Origem>${r.country}</Pais_Residencia_Origem>`,
      `    <Local_Residencia_Origem>${e(r.city)}</Local_Residencia_Origem>`,
      '  </Boletim_Alojamento>');
  }
  x.push('  <Envio>', `    <Numero_Ficheiro>${e(booking.id)}</Numero_Ficheiro>`,
    `    <Data_Movimento>${localStamp()}</Data_Movimento>`, '  </Envio>', '</MovimentoBAL>');
  return { xml: x.join('\n'), warnings, guestCount: rows.length };
}

// Veilige variant: nooit een exception, maar { ok, xml, warnings, error, problem: { kind, value } }.
function convert(booking, record) {
  try {
    return { ok: true, error: '', ...build(booking, record) };
  } catch (err) {
    if (err instanceof Problem) return { ok: false, xml: '', warnings: [], guestCount: 0, error: err.message, problem: { kind: err.kind, value: err.value, meta: err.meta } };
    throw err;
  }
}

module.exports = { build, convert, sibaDate, suggestDate };
