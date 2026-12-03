'use strict';

// Check-in-gegevens van een boeking -> SIBA-bestand (XML "MovimentoBAL", boletins de alojamento).
// Port van siba-sync/siba_sync/builder.py. Er wordt hier niets verstuurd; dit is alleen de conversie.

const config = require('./config');
const { toIso3, docType, Unsupported } = require('./nationalities');
const { SIBA_FIELDS } = require('../checkin');

class Incomplete extends Error {}

const escapeXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pad = (n) => String(n).padStart(2, '0');

// '12.12.2026', '12-12-2026', '12/12/2026' of '2026-12-12' -> '2026-12-12T00:00:00'
function sibaDate(s, label) {
  const text = String(s || '').trim();
  let m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/.exec(text);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}T00:00:00`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T00:00:00`;
  throw new Incomplete(`${label}: ongeldige datum “${text}”`);
}

const isoDay = (sibaStamp) => sibaStamp.slice(0, 10);

function localStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const get = (guest, key) => (guest.find(([k]) => k.toLowerCase() === key)?.[1] || '').trim();

// booking: { id, arrival, departure } (ISO-datums uit Smoobu); record: opgeslagen check-in ({ arrival, departure, guests }).
// -> { xml, warnings: [] }   of gooit Incomplete / Unsupported met een leesbare melding.
function build(booking, record) {
  const guests = record?.guests || [];
  if (!guests.length) throw new Incomplete('Check-in nog niet ingevuld (geen gasten)');

  const warnings = [];
  const arrival = sibaDate(record.arrival || booking.arrival, 'Aankomst');
  const departure = sibaDate(record.departure || booking.departure, 'Vertrek');
  if (booking.arrival && isoDay(arrival) !== booking.arrival) warnings.push(`Aankomst in het check-in-formulier (${isoDay(arrival)}) wijkt af van de boeking (${booking.arrival})`);
  if (booking.departure && isoDay(departure) !== booking.departure) warnings.push(`Vertrek in het check-in-formulier (${isoDay(departure)}) wijkt af van de boeking (${booking.departure})`);
  if (isoDay(departure) < isoDay(arrival)) throw new Incomplete('Vertrek ligt vóór aankomst');

  const rows = guests.map((g, i) => {
    const who = i === 0 ? 'Hoofdgast' : `Gast ${i + 1}`;
    const missing = SIBA_FIELDS.filter(([k]) => !get(g, k)).map(([, label]) => label);
    if (missing.length) throw new Incomplete(`${who}: ontbreekt ${missing.join(', ')}`);
    try {
      // Zoals in de plugin: het enige 'Country'-veld geldt voor documentland en residentie.
      const country = toIso3(get(g, 'country'), 'Land');
      return {
        last: get(g, 'last name'), first: get(g, 'first name'),
        nationality: toIso3(get(g, 'nationality'), 'Nationaliteit'),
        birth: sibaDate(get(g, 'date of birth'), 'Geboortedatum'),
        docNumber: get(g, 'document number'), docType: docType(get(g, 'document type')),
        country, city: get(g, 'city'),
      };
    } catch (e) {
      if (e instanceof Incomplete || e instanceof Unsupported) throw new e.constructor(`${who}: ${e.message}`);
      throw e;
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

// Veilige variant: nooit een exception, maar { ok, xml, warnings, error }.
function convert(booking, record) {
  try {
    return { ok: true, error: '', ...build(booking, record) };
  } catch (err) {
    if (err instanceof Incomplete || err instanceof Unsupported) return { ok: false, xml: '', warnings: [], guestCount: 0, error: err.message };
    throw err;
  }
}

module.exports = { build, convert, sibaDate };
