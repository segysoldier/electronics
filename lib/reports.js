import { day, addDays, addMonths, finYearStart, date, fail } from './util.js';
import { suppliersWithBalance, receivables } from './money.js';
import { reconcile } from './cctv.js';
import { can } from './auth.js';

export const range = (q) => { const to = date(q.to, 'To', day()), from = date(q.from, 'From', to.slice(0, 8) + '01'); return from > to ? fail('From date is after To date') : [from, to]; };
const one = (db, sql, ...a) => db.get(sql, ...a);
const S = 'ifnull(sum(%),0)';
const f = (c) => S.replace('%', c);

export function pnl(db, from, to) {
  const s = one(db, `SELECT ${f('taxable')} taxable, ${f('cost')} cost, ${f('total-taxable-cgst-sgst-igst')} rounding, ${f('total')} total, count(*) n FROM sales WHERE date BETWEEN ? AND ?`, from, to);
  const r = one(db, `SELECT ${f('taxable')} taxable, ${f('cost')} cost, ${f('total-taxable-cgst-sgst-igst')} rounding, ${f('total')} total FROM returns WHERE kind='sale' AND date BETWEEN ? AND ?`, from, to);
  // Goods sent back leave at average cost but are credited at the price paid; the gap is a gain or loss
  const b = one(db, `SELECT ${f("CASE kind WHEN 'back' THEN cost-taxable ELSE 0 END")} gap, ${f("CASE kind WHEN 'back' THEN -(total-taxable-tax) ELSE total-taxable-tax END")} rounding FROM (
    SELECT 'in' kind, 0 cost, taxable, cgst+sgst+igst tax, total FROM purchases WHERE status='received' AND received_at BETWEEN ? AND ? UNION ALL SELECT 'back', cost, taxable, cgst+sgst+igst, total FROM returns WHERE kind='purchase' AND date BETWEEN ? AND ?)`, from, to, from, to);
  const m = one(db, `SELECT ${f("CASE WHEN kind='income' THEN amount END")} income, ${f("CASE WHEN mode='exchange' THEN amount END")} exchange FROM money WHERE void IS NULL AND date BETWEEN ? AND ?`, from, to);
  const loss = db.val(`SELECT ${f("CASE WHEN type='found' THEN -qty*cost ELSE qty*cost END")} FROM stock_moves WHERE type IN ('missing','scrap','found') AND substr(at,1,10) BETWEEN ? AND ?`, from, to);
  // Salary counts in the month it was earned. An advance is money lent until then.
  const expenses = db.all("SELECT category, sum(amount) amount FROM (SELECT category, amount FROM money WHERE kind='expense' AND void IS NULL AND date BETWEEN ? AND ? UNION ALL SELECT 'Salary & wages', total FROM payslips WHERE void IS NULL AND date BETWEEN ? AND ?) GROUP BY category ORDER BY amount DESC", from, to, from, to);
  const sales = s.taxable - r.taxable, cost = s.cost - r.cost, spent = expenses.reduce((a, e) => a + e.amount, 0), rounding = s.rounding - r.rounding - b.rounding, stock_loss = Math.round(loss) + b.gap;
  return { bills: s.n, billed: s.total, returned: r.total, sales, cost, gross: sales - cost, stock_loss, exchange: m.exchange, income: m.income, expenses, spent, rounding, net: sales - cost - stock_loss - m.exchange - spent + m.income + rounding };
}

const GROUPS = {
  product: ['p.id', "p.brand||' '||p.name||CASE p.variant WHEN '' THEN '' ELSE ' '||p.variant END"], category: ['c.id', 'c.name'], group: ['c.grp', 'c.grp'], brand: ['p.brand', "CASE p.brand WHEN '' THEN 'No brand' ELSE p.brand END"],
  day: ['x.date', 'x.date'], month: ['substr(x.date,1,7)', 'substr(x.date,1,7)'], year: ['substr(x.date,1,4)', 'substr(x.date,1,4)'],
  customer: ['x.customer_id', "ifnull(cu.name,'Walk-in')"], staff: ['ifnull(e.id,-x.user_id)', "coalesce(e.name,u.name,'-')"],
};
// Sales less returns; amounts are before GST so that profit is right
export function salesBy(db, by, from, to) {
  const [key, label] = GROUPS[by] ?? fail('Unknown report');
  return db.all(`SELECT ${label} label, sum(x.qty) qty, sum(x.taxable) sales, sum(x.net) with_gst, sum(x.taxable)-cast(round(sum(x.cost)) AS INTEGER) profit, sum(x.back) returned FROM (
      SELECT s.date, s.customer_id, s.user_id, s.staff_id, i.product_id, i.qty, i.taxable, i.net, i.cost*i.qty cost, 0 back FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.date BETWEEN ? AND ?
      UNION ALL SELECT r.date, s.customer_id, s.user_id, s.staff_id, ri.product_id, -ri.qty, -ri.taxable, -ri.taxable-ri.tax, -i.cost*ri.qty, ri.qty FROM return_items ri JOIN returns r ON r.id=ri.return_id AND r.kind='sale' JOIN sale_items i ON i.id=ri.item_id JOIN sales s ON s.id=i.sale_id WHERE r.date BETWEEN ? AND ?
    ) x JOIN products p ON p.id=x.product_id JOIN categories c ON c.id=p.category_id LEFT JOIN customers cu ON cu.id=x.customer_id LEFT JOIN users u ON u.id=x.user_id LEFT JOIN staff e ON e.id=x.staff_id OR (x.staff_id IS NULL AND e.user_id=x.user_id)
    GROUP BY ${key} ORDER BY ${['day', 'month', 'year'].includes(by) ? 'label' : 'sales DESC'} LIMIT 20000`, from, to, from, to);
}

export function gst(db, from, to) {
  const rows = (kind) => {
    const [head, item, ref, key] = kind === 'sale' ? ['sales', 'sale_items', 'sale_id', 'date'] : ["(SELECT * FROM purchases WHERE status='received')", 'purchase_items', 'purchase_id', 'received_at'];
    return db.all(`SELECT gst_rate rate, sum(taxable) taxable, sum(tax-igst)/2.0 cgst, sum(tax-igst)/2.0 sgst, sum(igst) igst FROM (
      SELECT i.gst_rate, i.taxable, i.tax, CASE WHEN h.igst>0 THEN i.tax ELSE 0 END igst FROM ${item} i JOIN ${head} h ON h.id=i.${ref} WHERE h.${key} BETWEEN ? AND ?
      UNION ALL SELECT ri.gst_rate, -ri.taxable, -ri.tax, CASE WHEN r.igst>0 THEN -ri.tax ELSE 0 END FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE r.kind=? AND r.date BETWEEN ? AND ?) GROUP BY rate ORDER BY rate`, from, to, kind, from, to);
  };
  const output = rows('sale'), input = rows('purchase'), tax = (a) => a.reduce((n, r) => n + r.cgst + r.sgst + r.igst, 0);
  return { output, input, out_tax: tax(output), in_tax: tax(input), payable: tax(output) - tax(input),
    hsn: db.all(`SELECT hsn, unit, rate, sum(qty) qty, sum(taxable) taxable, sum(tax) tax FROM (SELECT i.hsn, i.unit, i.gst_rate rate, i.qty, i.taxable, i.tax FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.date BETWEEN ? AND ?
      UNION ALL SELECT i.hsn, i.unit, i.gst_rate, -ri.qty, -ri.taxable, -ri.tax FROM return_items ri JOIN returns r ON r.id=ri.return_id AND r.kind='sale' JOIN sale_items i ON i.id=ri.item_id WHERE r.date BETWEEN ? AND ?) GROUP BY hsn, unit, rate ORDER BY hsn`, from, to, from, to),
    register: db.all(`SELECT no, date, customer, gstin, taxable, cgst, sgst, igst, total FROM (SELECT s.id, s.no, s.date, ifnull(c.name,'Walk-in') customer, ifnull(c.gstin,'') gstin, s.taxable, s.cgst, s.sgst, s.igst, s.total FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.date BETWEEN ? AND ?
      UNION ALL SELECT r.id, r.no, r.date, ifnull(c.name,'Walk-in'), ifnull(c.gstin,''), -r.taxable, -r.cgst, -r.sgst, -r.igst, -r.total FROM returns r LEFT JOIN customers c ON c.id=r.party_id WHERE r.kind='sale' AND r.date BETWEEN ? AND ?) ORDER BY date, no`, from, to, from, to) };
}

export function monthly(db, months = 12, today = day()) {
  return Array.from({ length: months }, (_, i) => {
    const from = addMonths(today.slice(0, 8) + '01', i - months + 1), to = addDays(addMonths(from, 1), -1), p = pnl(db, from, to);
    const m = one(db, `SELECT ${f("CASE dir WHEN 'in' THEN amount END")} cash_in, ${f("CASE dir WHEN 'out' THEN amount END")} cash_out FROM money WHERE void IS NULL AND mode<>'exchange' AND kind<>'transfer' AND date BETWEEN ? AND ?`, from, to);
    return { month: from.slice(0, 7), sales: p.sales, gross: p.gross, net: p.net, ...m };
  });
}

export function dashboard(ctx) {
  const { db, user } = ctx, today = day(), month = today.slice(0, 8) + '01', money = can(user, 'finance');
  const billed = (from) => { const p = pnl(db, from, today); return { bills: p.bills, sales: p.billed - p.returned, profit: p.gross }; };
  const stock = one(db, `SELECT count(*) products, ${f('available')} units, ${f('(available+reserved+returned+damaged)*cost')} value, ${f('min_stock>0 AND available<=min_stock')} low, ${f('damaged')} damaged, ${f('returned')} returned FROM products WHERE active=1`);
  const low = db.all('SELECT id,name,brand,variant,available,min_stock,unit FROM products WHERE active=1 AND min_stock>0 AND available<=min_stock ORDER BY available/min_stock, name LIMIT 8');
  const out = { today: billed(today), month: billed(month), year: billed(finYearStart(today)), stock, low };
  if (!money) for (const k of ['today', 'month', 'year']) delete out[k].profit;
  if (!can(user, 'cost')) delete stock.value;
  const byDay = new Map(salesBy(db, 'day', addDays(today, -29), today).map((r) => [r.label, r.with_gst]));
  out.days = Array.from({ length: 30 }, (_, i) => { const d = addDays(today, i - 29); return { day: d, sales: byDay.get(d) ?? 0 }; });
  const prods = salesBy(db, 'product', month, today);
  out.sold = prods.reduce((a, r) => ({ sold: a.sold + r.qty + r.returned, returned: a.returned + r.returned }), { sold: 0, returned: 0 });
  if (can(user, 'collect')) {
    const due = receivables(db, today);
    out.udhaar = { total: due.reduce((a, c) => a + c.balance, 0), people: due.length, overdue: due.reduce((a, c) => a + c.overdue, 0) };
    out.upcoming = due.filter((c) => (c.promise?.date ?? c.next_due) <= addDays(today, 7)).slice(0, 8).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance, overdue: c.overdue, date: c.promise?.date ?? c.next_due, promise: c.promise?.status }));
  }
  if (money) {
    out.top = [...prods].sort((a, b) => b.profit - a.profit).slice(0, 6);
    out.categories = salesBy(db, 'category', month, today).slice(0, 7);
    out.supplier_due = suppliersWithBalance(db).reduce((a, s) => a + Math.max(0, s.balance), 0);
    out.expenses = pnl(db, month, today).spent;
    out.purchases = db.val(`SELECT ${f('total')} FROM purchases WHERE status='received' AND received_at BETWEEN ? AND ?`, month, today);
  }
  if (can(user, 'cctv')) { reconcile(db); out.cctv = db.all("SELECT e.id, e.at, e.dir, e.qty, c.name camera, p.name product FROM cctv_events e JOIN cameras c ON c.id=e.camera_id LEFT JOIN products p ON p.id=e.product_id WHERE e.status='alert' ORDER BY e.id DESC LIMIT 5"); out.cctv_count = db.val("SELECT count(*) FROM cctv_events WHERE status='alert'"); }
  if (can(user, 'claims')) out.claims = db.val("SELECT count(*) FROM claims WHERE status NOT IN ('closed','rejected')");
  return out;
}
