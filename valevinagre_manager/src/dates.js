'use strict';

// Datums zijn altijd 'YYYY-MM-DD'-strings en worden in UTC gerekend, zodat zomertijd nooit een dag laat verschuiven.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const isValidDate = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(toDate(s).getTime()) && fmt(toDate(s)) === s;
const weekday = (s) => ((toDate(s).getUTCDay() + 6) % 7) + 1; // 1 = maandag
const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY_MS);

function addDays(s, n) {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

function addMonths(s, n) {
  const d = toDate(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}

// Vandaag volgens de tijdzone van de server (Europe/Lisbon).
function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const WEEKDAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];

// "vr 4 dec 2026" (met weekday) of "4 dec 2026"
function formatDate(s, { weekday: withWeekday = false } = {}) {
  if (!isValidDate(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  const base = `${d} ${MONTHS[m - 1]} ${y}`;
  return withWeekday ? `${WEEKDAYS[weekday(s) - 1]} ${base}` : base;
}

// 1234.5 -> "€ 1.234,50"
function formatMoney(amount) {
  if (amount == null || amount === '') return '';
  const cents = Math.round(Number(amount) * 100);
  const abs = Math.abs(cents);
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cents < 0 ? '-' : ''}€ ${euros},${String(abs % 100).padStart(2, '0')}`;
}

// ISO-tijdstip -> "2 dec 2026 14:05" (tijdzone van de server)
function formatDateTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatAgo(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return 'nooit';
  const min = Math.floor((Date.now() - d) / 60_000);
  if (min < 1) return 'zojuist';
  if (min < 60) return `${min} min geleden`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} uur geleden`;
  return formatDateTime(iso);
}

// '2026-12' -> 'dec 2026'
function monthLabel(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  return m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : String(ym);
}

module.exports = { DATE_RE, isValidDate, diffDays, addDays, addMonths, today, formatDate, formatMoney, formatDateTime, formatAgo, monthLabel };
