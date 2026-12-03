'use strict';

// Gegevens van de eenheid (overgenomen uit de Chrome-plugin / siba-sync) en de SIBA-verbinding. Instellingen die je in de
// add-on invult (SIBA → Config) gaan voor op omgevingsvariabelen en die weer op de standaardwaarden.

const store = require('../store');

const setting = (key) => store.settings()[key];
const pick = (...values) => values.find((v) => v !== undefined && v !== null && String(v).trim() !== '') ?? '';

const UNIT = {
  Nome: 'Vale Vinagre',
  Abreviatura: 'VV',
  Morada: 'Vale Vinagre 101X',
  Localidade: 'Sao Bartolomeu de Messines',
  Codigo_Postal: '8375',
  Zona_Postal: '029',
  Telefone: '1966163761',
  Fax: '',
  Nome_Contacto: '',
  Email_Contacto: 'info@valevinagre.eu',
};

// SIBA stuurt de bevestiging (en foutmeldingen) per e-mail naar het adres in dit bestand (Email_Contacto).
const email = () => String(pick(setting('sibaEmail'), UNIT.Email_Contacto)).trim();

const ENDPOINTS = {
  production: 'https://siba.ssi.gov.pt/baws/boletinsalojamento.asmx',
  development: 'https://siba.ssi.gov.pt/bawsdev/boletinsalojamento.asmx', // testomgeving met een fictieve eenheid
};

module.exports = {
  UNIT,
  nipc: () => String(pick(setting('sibaNipc'), process.env.SIBA_NIPC, '242568920')).trim(),
  estab: () => String(pick(setting('sibaEstab'), process.env.SIBA_ESTAB_XML, '0')).trim(),
  key: () => String(pick(setting('sibaKey'), process.env.SIBA_CHAVE_ACESSO, '')).trim(),
  email,
  unit: () => ({ ...UNIT, Email_Contacto: email() }),
  environment: () => (setting('sibaEnv') === 'development' ? 'development' : 'production'),
  // SIBA_URL is alleen voor tests (een nep-server), niet voor gebruik
  url: () => process.env.SIBA_URL || ENDPOINTS[setting('sibaEnv') === 'development' ? 'development' : 'production'],
};
