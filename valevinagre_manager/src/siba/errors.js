'use strict';

// Foutmeldingen van SIBA (Codigo_Retorno) herkennen en terugbrengen tot iets wat je kunt oplossen, net als de controle vooraf.
// De codes hieronder zijn getest op de SIBA-testomgeving (bawsdev). SIBA publiceert geen volledige lijst; een onbekende code
// toont de tekst van SIBA en laat alle gegevens van die gast aanpassen.
//
// 'Linha' in het antwoord: regel 1 is de eenheid, regel 2 de eerste gast ("Registo 2"), regel 3 de tweede gast enz.
// Linha 0 betreft het hele bestand (verbinding, sleutel, schema).

const { SIBA_FIELDS } = require('../checkin');

const label = (key) => SIBA_FIELDS.find(([k]) => k === key)?.[1] || key;
const guestName = (i) => (i === 0 ? 'Hoofdgast' : `Gast ${i + 1}`);

// XML-element in een schemafout (code 75) -> veld in het check-in
const ELEMENT_KEY = {
  Apelido: 'last name', Nome: 'first name', Nacionalidade: 'nationality', Data_Nascimento: 'date of birth',
  Documento_Identificacao: 'document number', Pais_Emissor_Documento: 'country', Tipo_Documento: 'document type',
  Pais_Residencia_Origem: 'country', Local_Residencia_Origem: 'city',
};

const getValue = (record, guest, key) => {
  const g = record?.guests?.[guest];
  return (g?.find(([k]) => k.toLowerCase() === key)?.[1] || '').trim();
};

// Velden van één gast om te corrigeren (met de huidige waarde ingevuld)
const fieldsOf = (record, guest, keys) => keys.map((key) => ({ guest, key, label: label(key), value: getValue(record, guest, key) }));
const ALL_KEYS = SIBA_FIELDS.map(([k]) => k);

// Per code: wat is er mis en welk soort oplossing past erbij
//   field    -> velden aanpassen (kind 'missing')       country/doctype -> vertaling (kind 'country'/'doctype')
//   birth    -> geboortedatum (kind 'date')             future/departure -> datums van de boeking
//   config   -> verbinding met SIBA (NIPC, establishment, sleutel)
const BY_CODE = {
  10: { type: 'field', keys: ['last name'], text: 'SIBA accepteert de achternaam niet (verplicht en alleen letters)' },
  45: { type: 'field', keys: ['last name'], text: 'SIBA accepteert de achternaam niet als geldige naam' },
  12: { type: 'country', key: 'nationality', text: 'SIBA kent de nationaliteit niet' },
  14: { type: 'field', keys: ['document number'], text: 'Het documentnummer ontbreekt of wordt niet geaccepteerd' },
  15: { type: 'doctype', key: 'document type', text: 'SIBA herkent het documenttype niet (alleen P = paspoort, B = identiteitskaart, O = ander document)' },
  16: { type: 'country', key: 'country', text: 'SIBA kent het land dat het document uitgaf niet' },
  17: { type: 'country', key: 'country', text: 'SIBA kent het land van verblijf niet' },
  29: { type: 'birth', text: 'De geboortedatum ligt na vandaag' },
  42: { type: 'future', text: 'De aankomstdatum ligt na vandaag; SIBA neemt alleen aankomsten tot en met vandaag aan' },
  43: { type: 'departure', text: 'Het vertrek ligt vóór de aankomst' },
  51: { type: 'config', text: 'Het NIPC of establishment-nummer klopt niet' },
  60: { type: 'config', text: 'SIBA kon deze eenheid niet authentiseren: de toegangssleutel klopt niet' },
};

// Eén fout van SIBA -> { code, line, description, text, guest, kind, value, meta }
//   kind/value/meta werken zoals bij een Problem (zie problem.js) zodat dezelfde oplossingsformulieren gebruikt worden.
function interpretOne(err, record) {
  const code = Number(err.code);
  const line = Number(err.line);
  const guest = Number.isFinite(line) && line >= 2 ? line - 2 : -1;
  const known = BY_CODE[code];
  const out = { code: String(err.code), line, description: err.description, guest, kind: 'other', value: '', meta: {}, text: '' };
  const who = guest >= 0 ? `${guestName(guest)}: ` : '';

  if (known) {
    out.text = who + known.text;
    if (known.type === 'field') { out.kind = 'missing'; out.meta = { fields: fieldsOf(record, guest, known.keys) }; }
    else if (known.type === 'country' || known.type === 'doctype') { out.kind = known.type; out.value = getValue(record, guest, known.key); out.meta = { guest }; }
    else if (known.type === 'birth') { out.kind = 'date'; out.value = getValue(record, guest, 'date of birth'); out.meta = { guest, key: 'date of birth', label: 'Geboortedatum', suggestion: '' }; }
    else if (known.type === 'future') { out.kind = 'future'; out.meta = { guest: -1, key: 'arrival', label: 'Aankomst' }; }
    else if (known.type === 'departure') { out.kind = 'date'; out.value = record?.departure || ''; out.meta = { guest: -1, key: 'departure', label: 'Vertrek', suggestion: '' }; }
    else if (known.type === 'config') out.kind = 'config';
    return out;
  }

  // Schemafout (75): SIBA noemt het element dat niet klopt
  if (code === 75) {
    const el = /BAws:(\w+)/.exec(err.description || '')?.[1];
    const key = ELEMENT_KEY[el];
    out.text = `${who}SIBA kan een waarde niet lezen${el ? ` (${el})` : ''}`;
    if (key) {
      const guests = guest >= 0 ? [guest] : (record?.guests || []).map((_, i) => i);
      out.kind = 'missing'; out.meta = { fields: guests.flatMap((i) => fieldsOf(record, i, [key])) };
    }
    return out;
  }

  // Onbekende code: alle gegevens van de betreffende gast laten nakijken
  out.text = `${who}SIBA meldt een fout die de add-on nog niet kent (code ${err.code})`;
  if (guest >= 0 && record?.guests?.[guest]) { out.kind = 'missing'; out.meta = { fields: fieldsOf(record, guest, ALL_KEYS) }; }
  return out;
}

// Alle fouten van één afgewezen boeking, zonder dubbele oplossingen
function interpret(errors, record) {
  const seen = new Set();
  const list = [];
  for (const e of errors || []) {
    const p = interpretOne(e, record);
    const sig = `${p.kind}|${p.guest}|${p.value}|${(p.meta.fields || []).map((f) => f.key).join(',')}|${p.meta.key || ''}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    list.push(p);
  }
  return list;
}

module.exports = { interpret, interpretOne, BY_CODE };
