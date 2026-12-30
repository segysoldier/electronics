import { useCallback, useEffect, useRef, useState } from 'react';

let lost = null; // a save whose answer never arrived; sending the same thing again reuses its id, so it cannot be saved twice
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
export async function api(path, body, method = body ? 'POST' : 'GET') {
  let r; const same = method + path + JSON.stringify(body), id = lost?.same === same ? lost.id : newId();
  try {
    r = await fetch('/api' + path, { method, ...(method === 'GET' || method === 'DELETE' ? {} : { headers: { 'content-type': 'application/json', 'x-request-id': id }, body: JSON.stringify(body ?? {}) }) });
    if (lost?.id === id) lost = null;
  } catch { if (method !== 'GET') lost = { same, id }; throw new Error('Cannot reach the shop server. Check that it is running, then press save again. It will not be saved twice.'); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !['/login', '/me'].includes(path)) location.reload();
  if (!r.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong'), { status: r.status });
  return data;
}
export const put = (path, body) => api(path, body, 'PUT');

// Loads a path and keeps the old data on screen while it refreshes
export function useLoad(path) {
  const [s, set] = useState({ data: null, error: '' }), current = useRef(path);
  current.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try { const data = await api(path); if (current.current === path) set({ data, error: '' }); } catch (e) { if (current.current === path) set((o) => ({ ...o, error: e.message })); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { ...s, reload };
}

export const money = (p, digits) => p == null ? '-' : (p < 0 ? '−₹' : '₹') + (Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: digits ?? (Math.round(p) % 100 ? 2 : 0), maximumFractionDigits: digits ?? 2 });
export const whole = (p) => money(Math.round(p / 100) * 100);
export const short = (p) => { const r = Math.abs(p) / 100, s = p < 0 ? '−₹' : '₹'; return s + (r >= 1e7 ? (r / 1e7).toFixed(1) + ' Cr' : r >= 1e5 ? (r / 1e5).toFixed(1) + ' L' : r >= 1e3 ? (r / 1e3).toFixed(0) + 'k' : Math.round(r)); };
export const qty = (n, unit = '') => `${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${unit ? ' ' + unit : ''}`;
export const dmy = (s) => { if (!s) return '-'; const [y, m, d] = s.slice(0, 10).split('-'); return `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
export const paise = (v) => { const s = String(v ?? '').replace(/[,₹\s]/g, ''); if (!s) return 0; const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
export const rupee = (p) => p ? String(p / 100) : '';
export const pname = (p) => [p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? p.brand : '', p.name, p.model, p.variant].filter(Boolean).join(' ');
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const shift = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };

export function download(name, rows, columns) {
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+@\t\r]|^-(?![\d.]+$)/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const csv = [columns.map((c) => cell(c.label)), ...rows.map((r) => columns.map((c) => cell(c.text ? c.text(r) : c.money ? (r[c.key] ?? 0) / 100 : r[c.key])))].map((r) => r.join(',')).join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: name + '.csv' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false; text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; if (c === '\n') rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell.trim());
  const [head, ...body] = rows.filter((r) => r.some(Boolean));
  return body.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.toLowerCase().trim().replace(/\s+/g, '_'), r[i] ?? ''])));
}
export const STATES = Object.entries({ '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra & Nagar Haveli and Daman & Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman & Nicobar', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh' }).sort(([a], [b]) => a.localeCompare(b)).map(([value, label]) => ({ value, label }));
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'], TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const say = (n) => {
  for (const [v, w] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']]) if (n >= v) return `${say(Math.floor(n / v))} ${w}${n % v ? ' ' + say(n % v) : ''}`;
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
};
export const words = (p) => `Rupees ${say(Math.round(p / 100)) || 'Zero'} Only`;
