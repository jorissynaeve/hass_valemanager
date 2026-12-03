'use strict';

// Gegevens van de eenheid (overgenomen uit de Chrome-plugin / siba-sync). Te overschrijven met omgevingsvariabelen.
// De toegangssleutel (chave de acesso) hoort hier bewust niet: die is pas nodig bij het doorsturen.

const env = (name, fallback) => process.env[name] || fallback;

module.exports = {
  NIPC: env('SIBA_NIPC', '242568920'),
  ESTAB_XML: env('SIBA_ESTAB_XML', '0'),
  UNIT: {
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
  },
};
