// Amounts are whole paise and dates are 'YYYY-MM-DD' in the computer's own time zone, everywhere.
export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const fail = (message, status) => { throw new AppError(message, status); };

const pad = (n) => String(n).padStart(2, '0');
export const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const now = (d = new Date()) => `${day(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const parts = (s) => s.slice(0, 10).split('-').map(Number);
export const addDays = (s, n) => { const [y, m, d] = parts(s); return day(new Date(y, m - 1, d + n)); };
export function addMonths(s, n) {
  const [y, m, d] = parts(s);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  return day(new Date(y, m - 1 + n, Math.min(d, last)));
}
export const daysBetween = (a, b) => {
  const [y, m, d] = parts(a), [Y, M, D] = parts(b);
  return Math.round((Date.UTC(Y, M - 1, D) - Date.UTC(y, m - 1, d)) / 864e5);
};
// Indian financial year, April to March: '26-27'
export const finYear = (s) => {
  const [y, m] = parts(s); const start = m >= 4 ? y : y - 1;
  return `${pad(start % 100)}-${pad((start + 1) % 100)}`;
};
export const finYearStart = (s) => { const [y, m] = parts(s); return `${m >= 4 ? y : y - 1}-04-01`; };

export const round3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const rupees = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

export const str = (v, label, { max = 200, required = false } = {}) => {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) fail(`${label} is required`);
  if (s.length > max) fail(`${label} is too long`);
  return s;
};
export const int = (v, label, { min = 0, max = 1e13 } = {}) => {
  const n = v === '' || v == null ? 0 : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} is not a valid amount`);
  return n;
};
export const num = (v, label, { min = 0, max = 1e9 } = {}) => {
  const n = v === '' || v == null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) fail(`${label} is not a valid number`);
  return n;
};
export const oneOf = (v, list, label) => list.includes(v) ? v : fail(`${label} is not valid`);
export const date = (v, label = 'Date', fallback) => {
  if (!v && fallback !== undefined) return fallback;
  if (!/^\d{4}-\d\d-\d\d$/.test(v ?? '') || addDays(v, 0) !== v) fail(`${label} is not a valid date`);
  return v;
};
export const phone = (v) => {
  let s = String(v ?? '').replace(/\D/g, '');
  if (!s) return '';
  if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
  return /^[6-9]\d{9}$/.test(s) ? s : fail('Enter a 10 digit mobile number');
};
export const gstin = (v) => {
  const s = String(v ?? '').trim().toUpperCase();
  return !s || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(s) ? s : fail('GSTIN should be 15 characters, like 07ABCDE1234F1Z5');
};
// 'price ₹100 to ₹90' for the activity log; fields is { column: [words, format] }
export const changes = (old, row, fields) => old ? Object.entries(fields).filter(([k]) => k in row && row[k] !== old[k]).map(([k, [label, show = String]]) => `${label} ${show(old[k])} to ${show(row[k])}`).join(', ') : '';
