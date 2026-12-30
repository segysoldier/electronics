// Forecasts come from this shop's own bills, using plain statistics. Nothing is sent to an outside service.
import { day, addDays, addMonths, daysBetween, rupees as exact } from './util.js';
import { salesBy, pnl } from './reports.js';
import { receivables } from './money.js';
import { shop } from './db.js';
const rupees = (paise) => exact(Math.round(paise / 100) * 100);

// Typical North Indian demand by month (January first), used until the shop has a year of its own sales
const TYPICAL = {
  all: Array(12).fill(1),
  summer: [0.2, 0.4, 1.0, 1.9, 2.6, 2.3, 1.4, 0.9, 0.6, 0.4, 0.2, 0.1],
  winter: [2.4, 1.2, 0.4, 0.2, 0.1, 0.1, 0.1, 0.2, 0.4, 1.4, 2.6, 2.9],
  festive: [0.8, 0.8, 0.9, 0.9, 0.9, 0.8, 0.8, 1.0, 1.2, 1.9, 1.3, 0.7],
};
// How each category's sales are spread over the year: from the last 12 full months once there are that many, else the usual season
export function seasonIndexes(db, categories, today = day()) {
  const thisMonth = today.slice(0, 7) + '-01', first = db.val('SELECT min(date) FROM sales'), sold = new Map();
  if (first && addMonths(first.slice(0, 8) + '01', 13) <= today) for (const r of db.all(`SELECT p.category_id c, cast(substr(s.date,6,2) AS INTEGER) m, sum(i.qty-i.returned) q FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN products p ON p.id=i.product_id WHERE s.date>=? AND s.date<? GROUP BY c, m`, addMonths(thisMonth, -12), thisMonth)) {
    if (!sold.has(r.c)) sold.set(r.c, Array(12).fill(0)); sold.get(r.c)[r.m - 1] = r.q;
  }
  return new Map(categories.map((c) => {
    const q = sold.get(c.id) ?? [], avg = q.reduce((a, b) => a + b, 0) / 12, learned = q.filter((n) => n > 0).length >= 6;
    return [c.id, { ...c, index: learned ? q.map((n) => Math.max(0.05, n / avg)) : TYPICAL[c.season] ?? TYPICAL.all, learned }];
  }));
}
// Expected sales over the next `days`: recent sales with the season taken out, then the coming season put back
const spans = new Map(); // the same few date ranges are used for every product
function span(today, from, to) {
  const key = `${today} ${from} ${to}`; if (!spans.has(key)) { if (spans.size > 20) spans.clear(); spans.set(key, Array.from({ length: to - from }, (_, i) => { const d = addDays(today, from + i); return [d, Number(d.slice(5, 7)) - 1]; })); }
  return spans.get(key);
}
export function forecast(soldByDay, index, today, days, history = 90) {
  let units = 0, weight = 0;
  for (const [d, month] of span(today, -history, 0)) { units += soldByDay.get(d) ?? 0; weight += index[month]; }
  return weight ? (units / weight) * span(today, 0, days).reduce((a, [, month]) => a + index[month], 0) : 0;
}

export function insights(db, today = day()) {
  const cfg = shop(db), sold = new Map(), last = new Map();
  for (const r of db.all('SELECT i.product_id p, s.date, sum(i.qty-i.returned) q FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.date>=? GROUP BY p, s.date', addDays(today, -90))) {
    if (!sold.has(r.p)) sold.set(r.p, new Map());
    sold.get(r.p).set(r.date, r.q);
  }
  for (const r of db.all('SELECT i.product_id p, max(s.date) d FROM sale_items i JOIN sales s ON s.id=i.sale_id GROUP BY p')) last.set(r.p, r.d);
  const coming = new Map(db.all("SELECT product_id p, sum(ordered) q FROM purchase_items i JOIN purchases u ON u.id=i.purchase_id WHERE u.status='ordered' GROUP BY p").map((r) => [r.p, r.q]));
  const cats = seasonIndexes(db, db.all('SELECT * FROM categories'), today);
  const month = Number(today.slice(5, 7)) - 1, ahead = (month + 1) % 12;
  const items = db.all('SELECT p.*, s.name supplier FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.active=1').map((p) => {
    const cat = cats.get(p.category_id), days = sold.get(p.id) ?? new Map(), need = forecast(days, cat.index, today, cfg.lead_days + cfg.cover_days);
    const next30 = forecast(days, cat.index, today, 30), sold30 = [...days].filter(([d]) => d > addDays(today, -30)).reduce((a, [, q]) => a + q, 0);
    const onOrder = coming.get(p.id) ?? 0, short = need + p.min_stock - p.available - onOrder;
    const net = p.price / (1 + p.gst_rate / 100), age = daysBetween(last.get(p.id) ?? p.created_at, today);
    return { id: p.id, name: [p.brand, p.name, p.variant].filter(Boolean).join(' '), category: cat.name, unit: p.unit, supplier: p.supplier, supplier_id: p.supplier_id, available: p.available, on_order: onOrder, sold30, next30: Math.round(next30),
      order: short > 0 && (next30 >= 0.5 || p.available < p.min_stock) ? Math.ceil(short) : 0, cost: p.cost, price: p.price, margin: net && p.cost ? ((net - p.cost) / net) * 100 : null, idle: age, stuck: Math.round(p.available * p.cost), days_left: next30 > 0 ? Math.round((p.available / next30) * 30) : null };
  });
  const by = (k, dir = -1) => (a, b) => dir * (a[k] - b[k]);
  const seasons = [...cats.values()].map((c) => ({ name: c.name, now: c.index[month], next: c.index[ahead], learned: c.learned })).filter((c) => Math.abs(c.next - c.now) > 0.25).sort((a, b) => b.next / b.now - a.next / a.now);
  const out = {
    restock: items.filter((i) => i.order).sort((a, b) => (a.days_left ?? 999) - (b.days_left ?? 999)).slice(0, 100),
    fast: items.filter((i) => i.sold30 > 0).sort(by('sold30')).slice(0, 15), slow: items.filter((i) => i.available > 0 && i.idle >= 60).sort(by('stuck')).slice(0, 30),
    low_margin: items.filter((i) => i.margin != null && i.price && i.margin < cfg.low_margin_pct).sort(by('margin', 1)).slice(0, 30), seasons, customers: customerGroups(db, today), low_margin_pct: cfg.low_margin_pct,
  };
  out.summary = summary(db, out, today);
  return out;
}

export function customerGroups(db, today = day()) {
  const rows = db.all(`SELECT c.id, c.name, c.phone, c.offers_ok, count(s.id) bills, ifnull(sum(s.total),0) spent, max(s.date) last,
    (SELECT k.name FROM sale_items i JOIN sales x ON x.id=i.sale_id JOIN products p ON p.id=i.product_id JOIN categories k ON k.id=p.category_id WHERE x.customer_id=c.id GROUP BY k.id ORDER BY sum(i.net) DESC LIMIT 1) favourite
    FROM customers c JOIN sales s ON s.customer_id=c.id GROUP BY c.id ORDER BY spent DESC`);
  const cut = rows[Math.max(0, Math.ceil(rows.length * 0.2) - 1)]?.spent ?? 0;
  return rows.map((r) => ({ ...r, group: daysBetween(r.last, today) > 180 ? 'Not seen in 6 months' : r.spent >= cut ? 'Top customer' : r.bills > 1 ? 'Regular' : 'New' }));
}

function summary(db, i, today) {
  const at = Number(today.slice(8)), from = today.slice(0, 8) + '01', a = pnl(db, from, today), pf = addMonths(from, -1), prevEnd = addDays(from, -1);
  const pt = addDays(pf, at - 1) > prevEnd ? prevEnd : addDays(pf, at - 1), b = pnl(db, pf, pt), lines = [];
  if (a.bills || b.bills) {
    const change = b.sales > 0 ? Math.round(((a.sales - b.sales) / b.sales) * 100) : null;
    lines.push(`This month's sales are ${rupees(a.sales)} before GST from ${a.bills} bills` + (change === null ? '.' : `, ${change === 0 ? 'level with' : `${Math.abs(change)}% ${change > 0 ? 'above' : 'below'}`} the same days last month.`));
    lines.push(`Gross profit is ${rupees(a.gross)}${a.sales > 0 ? ` (${Math.round((a.gross / a.sales) * 100)}% of sales)` : ''}. After expenses and stock losses, ${rupees(Math.abs(a.net))} is ${a.net >= 0 ? 'left' : 'the loss'}.`);
  }
  const top = salesBy(db, 'category', from, today)[0]; if (top?.sales > 0) lines.push(`${top.label} is the biggest category this month at ${rupees(top.sales)}.`);
  const urgent = i.restock.filter((r) => r.days_left !== null && r.days_left <= 7); if (urgent.length) lines.push(`${urgent.length} product${urgent.length > 1 ? 's' : ''} may run out within a week, starting with ${urgent[0].name}.`);
  const stuck = i.slow.reduce((n, r) => n + r.stuck, 0); if (stuck) lines.push(`${rupees(stuck)} is tied up in goods that have not sold for 60 days or more.`);
  const due = receivables(db, today).reduce((n, c) => n + c.overdue, 0); if (due) lines.push(`${rupees(due)} of udhaar is past its due date.`);
  const up = i.seasons.find((s) => s.next > s.now * 1.3); if (up) lines.push(`Demand for ${up.name.toLowerCase()} usually rises next month, so order early.`);
  return lines.length ? lines : ['Make a few bills and this page will start explaining how the shop is doing.'];
}
