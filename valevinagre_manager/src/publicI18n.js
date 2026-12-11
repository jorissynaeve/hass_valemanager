'use strict';

// Vertalingen voor de publieke laadpagina: dezelfde talen en dezelfde werking als de gastenpagina (check-in) van de channel-manager:
// EN, NL, FR en DE; volgorde ?lang= > cookie > Accept-Language > Engels; ontbrekende sleutels vallen terug op Engels.
// De beheer-UI blijft Nederlands.

const LANGS = [
  { code: 'en', label: 'EN', locale: 'en-GB' },
  { code: 'nl', label: 'NL', locale: 'nl-BE' },
  { code: 'fr', label: 'FR', locale: 'fr-BE' },
  { code: 'de', label: 'DE', locale: 'de-DE' },
];
const DEFAULT = 'en';

const DICT = {
  en: {
    brand_tag: 'CHARGING',
    title: 'Charging sessions',
    index_lead: 'See what you charged during your stay. Enter your booking number.',
    booking_number: 'Booking number',
    show: 'Show',
    enter_number: 'Enter booking number',
    other_number: 'Another booking number',
    err_digits: 'Enter your booking number: digits only.',
    booking_ref: 'booking {id}',
    no_data_title: 'No charging data',
    no_data_text: 'No charging data is available for this booking.',
    truncated: 'Not all charging sessions from the start of this stay are still available. The overview may be incomplete.',
    totals: 'Total',
    sessions: 'Sessions',
    charged: 'Charged',
    cost: 'Cost',
    col_start: 'Start',
    col_duration: 'Duration',
    col_energy: 'Energy',
    col_rate: 'Rate',
    hours_unit: 'h',
    active: 'Charging now (started {time}). This session appears in the overview once it has finished.',
    none_title: 'No charging sessions yet',
    none_text: 'Nothing was charged during this stay ({from} to {to}).',
    unknown_one: '{n} session has no measured energy and is not included in the total.',
    unknown_other: '{n} sessions have no measured energy and are not included in the total.',
    shown_range: 'Shown: charging sessions started between {from} and {to}.',
    not_found_title: 'Booking not found',
    not_found_text: 'Check the booking number and try again.',
    page_not_found_title: 'Page not found',
    page_not_found_text: 'This page does not exist.',
    too_many_title: 'Please wait',
    too_many_text: 'Too many requests have been made. Please try again in a few minutes.',
    unavailable_title: 'Temporarily unavailable',
    unavailable_text: 'The charging data cannot be retrieved right now. Please try again in a few minutes.',
    error_title: 'Something went wrong',
    error_text: 'Please try again later.',
    language: 'Language',
  },
  nl: {
    brand_tag: 'LADEN',
    title: 'Laadsessies',
    index_lead: 'Bekijk wat u tijdens uw verblijf hebt geladen. Vul uw boekingsnummer in.',
    booking_number: 'Boekingsnummer',
    show: 'Tonen',
    enter_number: 'Boekingsnummer invullen',
    other_number: 'Ander boekingsnummer',
    err_digits: 'Vul uw boekingsnummer in: alleen cijfers.',
    booking_ref: 'boeking {id}',
    no_data_title: 'Geen laadgegevens',
    no_data_text: 'Voor deze boeking zijn geen laadgegevens beschikbaar.',
    truncated: 'Van het begin van dit verblijf zijn niet alle laadsessies meer beschikbaar. Het overzicht kan onvolledig zijn.',
    totals: 'Totaal',
    sessions: 'Sessies',
    charged: 'Geladen',
    cost: 'Kosten',
    col_start: 'Start',
    col_duration: 'Duur',
    col_energy: 'Energie',
    col_rate: 'Tarief',
    hours_unit: 'u',
    active: 'Er wordt nu geladen (gestart {time}). Deze sessie staat in het overzicht zodra ze klaar is.',
    none_title: 'Nog geen laadsessies',
    none_text: 'Tijdens dit verblijf ({from} tot {to}) is niets geladen.',
    unknown_one: '{n} sessie heeft geen gemeten energie en telt niet mee in het totaal.',
    unknown_other: '{n} sessies hebben geen gemeten energie en tellen niet mee in het totaal.',
    shown_range: 'Getoond: laadsessies gestart tussen {from} en {to}.',
    not_found_title: 'Boeking niet gevonden',
    not_found_text: 'Controleer het boekingsnummer en probeer het opnieuw.',
    page_not_found_title: 'Pagina niet gevonden',
    page_not_found_text: 'Deze pagina bestaat niet.',
    too_many_title: 'Even geduld',
    too_many_text: 'Er zijn te veel aanvragen gedaan. Probeer het over een paar minuten opnieuw.',
    unavailable_title: 'Tijdelijk niet beschikbaar',
    unavailable_text: 'De laadgegevens kunnen nu niet worden opgehaald. Probeer het over enkele minuten opnieuw.',
    error_title: 'Er ging iets mis',
    error_text: 'Probeer het later opnieuw.',
    language: 'Taal',
  },
  fr: {
    brand_tag: 'RECHARGE',
    title: 'Sessions de recharge',
    index_lead: 'Consultez ce que vous avez rechargé pendant votre séjour. Saisissez votre numéro de réservation.',
    booking_number: 'Numéro de réservation',
    show: 'Afficher',
    enter_number: 'Saisir le numéro de réservation',
    other_number: 'Autre numéro de réservation',
    err_digits: 'Saisissez votre numéro de réservation : uniquement des chiffres.',
    booking_ref: 'réservation {id}',
    no_data_title: 'Aucune donnée de recharge',
    no_data_text: 'Aucune donnée de recharge n’est disponible pour cette réservation.',
    truncated: 'Toutes les sessions de recharge du début de ce séjour ne sont plus disponibles. L’aperçu peut être incomplet.',
    totals: 'Total',
    sessions: 'Sessions',
    charged: 'Rechargé',
    cost: 'Coût',
    col_start: 'Début',
    col_duration: 'Durée',
    col_energy: 'Énergie',
    col_rate: 'Tarif',
    hours_unit: 'h',
    active: 'Recharge en cours (commencée le {time}). Cette session apparaîtra dans l’aperçu une fois terminée.',
    none_title: 'Pas encore de sessions de recharge',
    none_text: 'Rien n’a été rechargé pendant ce séjour ({from} au {to}).',
    unknown_one: '{n} session n’a pas d’énergie mesurée et n’est pas comprise dans le total.',
    unknown_other: '{n} sessions n’ont pas d’énergie mesurée et ne sont pas comprises dans le total.',
    shown_range: 'Affichées : sessions de recharge commencées entre le {from} et le {to}.',
    not_found_title: 'Réservation introuvable',
    not_found_text: 'Vérifiez le numéro de réservation et réessayez.',
    page_not_found_title: 'Page introuvable',
    page_not_found_text: 'Cette page n’existe pas.',
    too_many_title: 'Veuillez patienter',
    too_many_text: 'Trop de requêtes ont été effectuées. Veuillez réessayer dans quelques minutes.',
    unavailable_title: 'Temporairement indisponible',
    unavailable_text: 'Les données de recharge ne peuvent pas être récupérées pour le moment. Veuillez réessayer dans quelques minutes.',
    error_title: 'Une erreur s’est produite',
    error_text: 'Veuillez réessayer plus tard.',
    language: 'Langue',
  },
  de: {
    brand_tag: 'LADEN',
    title: 'Ladevorgänge',
    index_lead: 'Sehen Sie, was Sie während Ihres Aufenthalts geladen haben. Geben Sie Ihre Buchungsnummer ein.',
    booking_number: 'Buchungsnummer',
    show: 'Anzeigen',
    enter_number: 'Buchungsnummer eingeben',
    other_number: 'Andere Buchungsnummer',
    err_digits: 'Geben Sie Ihre Buchungsnummer ein: nur Ziffern.',
    booking_ref: 'Buchung {id}',
    no_data_title: 'Keine Ladedaten',
    no_data_text: 'Für diese Buchung sind keine Ladedaten verfügbar.',
    truncated: 'Nicht alle Ladevorgänge vom Beginn dieses Aufenthalts sind noch verfügbar. Die Übersicht ist möglicherweise unvollständig.',
    totals: 'Gesamt',
    sessions: 'Vorgänge',
    charged: 'Geladen',
    cost: 'Kosten',
    col_start: 'Start',
    col_duration: 'Dauer',
    col_energy: 'Energie',
    col_rate: 'Tarif',
    hours_unit: 'Std.',
    active: 'Es wird gerade geladen (gestartet {time}). Dieser Vorgang erscheint in der Übersicht, sobald er beendet ist.',
    none_title: 'Noch keine Ladevorgänge',
    none_text: 'Während dieses Aufenthalts ({from} bis {to}) wurde nichts geladen.',
    unknown_one: '{n} Ladevorgang hat keine gemessene Energie und ist nicht in der Summe enthalten.',
    unknown_other: '{n} Ladevorgänge haben keine gemessene Energie und sind nicht in der Summe enthalten.',
    shown_range: 'Angezeigt: Ladevorgänge, die zwischen {from} und {to} gestartet wurden.',
    not_found_title: 'Buchung nicht gefunden',
    not_found_text: 'Prüfen Sie die Buchungsnummer und versuchen Sie es erneut.',
    page_not_found_title: 'Seite nicht gefunden',
    page_not_found_text: 'Diese Seite existiert nicht.',
    too_many_title: 'Bitte warten',
    too_many_text: 'Es wurden zu viele Anfragen gestellt. Bitte versuchen Sie es in einigen Minuten erneut.',
    unavailable_title: 'Vorübergehend nicht verfügbar',
    unavailable_text: 'Die Ladedaten können gerade nicht abgerufen werden. Bitte versuchen Sie es in einigen Minuten erneut.',
    error_title: 'Etwas ist schiefgelaufen',
    error_text: 'Bitte versuchen Sie es später erneut.',
    language: 'Sprache',
  },
};

// Het gastenportaal heeft zijn eigen woordenlijst; bij dubbele sleutels wint die van het portaal (bv. brand_tag).
const PORTAL = require('./portalI18n');
for (const code of Object.keys(DICT)) Object.assign(DICT[code], PORTAL[code]);

const isLang = (c) => LANGS.some((l) => l.code === c);
const localeOf = (code) => (LANGS.find((l) => l.code === code) || LANGS[0]).locale;

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ongeldige cookie: negeren */ }
  }
  return out;
}

// source: 'query' (?lang=), 'cookie' (eerdere keuze van de gast), 'header' (browsertaal) of 'default'. Alleen 'query' en 'cookie' zijn een keuze van de gast.
function detectLang(req) {
  const q = String(req.query?.lang ?? '');
  if (isLang(q)) return { code: q, explicit: true, source: 'query' };
  const c = parseCookies(req.headers.cookie).lang;
  if (isLang(c)) return { code: c, explicit: false, source: 'cookie' };
  for (const part of String(req.headers['accept-language'] || '').split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLang(code)) return { code, explicit: false, source: 'header' };
  }
  return { code: DEFAULT, explicit: false, source: 'default' };
}

// De taal van een Smoobu-boeking ('nl', 'nl-BE', 'Dutch', 'Nederlands', …) als onze taalcode; '' als we die taal niet hebben.
const LANGUAGE_NAMES = {
  english: 'en', engels: 'en', anglais: 'en', englisch: 'en',
  dutch: 'nl', nederlands: 'nl', 'néerlandais': 'nl', niederlandisch: 'nl', 'niederländisch': 'nl',
  french: 'fr', 'français': 'fr', francais: 'fr', frans: 'fr', franzosisch: 'fr', 'französisch': 'fr',
  german: 'de', deutsch: 'de', duits: 'de', allemand: 'de',
};
function fromBookingLanguage(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v) return '';
  if (LANGUAGE_NAMES[v]) return LANGUAGE_NAMES[v];
  const code = v.slice(0, 2);
  return /^[a-z]{2}([-_].*)?$/.test(v) && isLang(code) ? code : '';
}

function translator(code) {
  const dict = DICT[code] || DICT[DEFAULT];
  function t(key, params = {}) {
    let s = dict[key] ?? DICT[DEFAULT][key] ?? key;
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  }
  // t.plural('p_nights', 3) -> sleutel 'p_nights_other' met {n} = 3
  t.plural = (key, n, params = {}) => t(`${key}_${n === 1 ? 'one' : 'other'}`, { n, ...params });
  return t;
}

// Datum, tijd, bedrag en getallen in de notatie van de gekozen taal. Tijdzone: die van de server (Europe/Lisbon).
function formatters(code) {
  const locale = localeOf(code);
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const dayTime = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const rate = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const kwh = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const t = translator(code);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: (s) => { const [y, m, d] = String(s).split('-').map(Number); return day.format(new Date(y, m - 1, d)); },
    time: (unix) => (unix == null ? '' : dayTime.format(new Date(unix * 1000))),
    duration: (sec) => (sec == null ? '' : `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))} ${t('hours_unit')}`),
    money: (n) => money.format(n),
    number: (n) => kwh.format(n),
    kwh: (n) => (n == null ? '—' : `${kwh.format(n)} kWh`),
    tariff: (n) => (n == null ? '—' : `${rate.format(n)}/kWh`),
  };
}

module.exports = { LANGS, DEFAULT, detectLang, fromBookingLanguage, translator, localeOf, formatters };
