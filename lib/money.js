import { fail, str, int, oneOf, date, day, now, daysBetween } from './util.js';
import { openDay } from './db.js';
import { can } from './auth.js';

export const MODES = ['cash', 'upi', 'card', 'bank', 'cheque'];
export const EXPENSES = ['Rent', 'Salary & wages', 'Electricity', 'Transport & delivery', 'Repairs', 'Tea & refreshments', 'Packing', 'Marketing', 'Bank charges', 'Phone & internet', 'Other'];
const SERIES = { in: 'REC', out: 'PAY' };

export function addMoney(ctx, r) {
  const d = r.date ?? day();
  const no = ctx.db.nextNo(SERIES[r.dir], d);
  return { no, id: ctx.db.insert('money', { created_at: now(), user_id: ctx.user?.id ?? null, ...r, date: d, no }) };
}
const pastDate = (v) => { const d = date(v, 'Date', day()); return d > day() ? fail('Date cannot be in the future') : d; };
export const base = (b) => ({ date: pastDate(b.date), mode: oneOf(b.mode, MODES, 'Payment mode'), amount: int(b.amount, 'Amount', { min: 1 }), reference: str(b.reference, 'Reference'), note: str(b.note, 'Note') });

export function customerPayment(ctx, b) {
  const { db } = ctx, c = db.get('SELECT * FROM customers WHERE id=?', b.customer_id ?? 0) ?? fail('Choose a customer');
  return db.tx(() => {
    const r = addMoney(ctx, { ...base(b), dir: 'in', kind: 'customer', party_id: c.id });
    return { ...r, balance: customerBalance(db, c.id) };
  });
}
export function supplierPayment(ctx, b) {
  const { db } = ctx, s = db.get('SELECT * FROM suppliers WHERE id=?', b.supplier_id ?? 0) ?? fail('Choose a supplier');
  return db.tx(() => ({ ...addMoney(ctx, { ...base(b), dir: b.refund ? 'in' : 'out', kind: 'supplier', party_id: s.id }), balance: supplierBalance(db, s.id) }));
}
export const expense = (ctx, b) => ctx.db.tx(() => addMoney(ctx, { ...base(b), dir: 'out', kind: 'expense', category: str(b.category, 'Category', { required: true }) }));
// Owner puts money in / takes it out, or cash goes to the bank and back
export function ownerMoney(ctx, b) {
  const row = base(b), type = oneOf(b.type, ['invest', 'withdraw', 'transfer', 'income'], 'Type');
  return ctx.db.tx(() => {
    if (type === 'income') return addMoney(ctx, { ...row, dir: 'in', kind: 'income', category: 'Other income' });
    if (type !== 'transfer') return addMoney(ctx, { ...row, dir: type === 'invest' ? 'in' : 'out', kind: 'owner' });
    const to = oneOf(b.to, MODES, 'Move to');
    if (to === row.mode) fail('Choose two different places');
    const a = addMoney(ctx, { ...row, dir: 'out', kind: 'transfer' });
    const z = addMoney(ctx, { ...row, mode: to, dir: 'in', kind: 'transfer', ref_type: 'transfer', ref_id: a.id });
    ctx.db.update('money', a.id, { ref_type: 'transfer', ref_id: z.id });
    return a;
  });
}
export function voidMoney(ctx, id, reason) {
  const { db } = ctx, m = db.get('SELECT * FROM money WHERE id=? AND void IS NULL', id) ?? fail('Entry not found or already cancelled');
  if (m.ref_type === 'sale' && !m.party_id) fail('This payment belongs to a walk-in bill. Use a sales return instead.');
  if (m.ref_type === 'return') fail('This refund belongs to a return and cannot be cancelled on its own');
  if (m.kind === 'staff' && !can(ctx.user, 'salary')) fail('Only the owner or accountant can cancel a staff payment', 403);
  reason = str(reason, 'Reason', { required: true }); openDay(db, m.date);
  db.tx(() => { db.update('money', id, { void: reason }); if (m.ref_type === 'transfer') db.update('money', m.ref_id, { void: reason }); });
}

// Balances are always added up from the entries, never stored, so they cannot drift.
const CUSTOMER = `c.opening + ifnull((SELECT sum(total) FROM sales WHERE customer_id=c.id),0) - ifnull((SELECT sum(total) FROM returns WHERE kind='sale' AND party_id=c.id),0)
 - ifnull((SELECT sum(CASE dir WHEN 'in' THEN amount ELSE -amount END) FROM money WHERE kind='customer' AND party_id=c.id AND void IS NULL),0)`;
const SUPPLIER = `s.opening + ifnull((SELECT sum(total) FROM purchases WHERE supplier_id=s.id AND status='received'),0) - ifnull((SELECT sum(total) FROM returns WHERE kind='purchase' AND party_id=s.id),0)
 - ifnull((SELECT sum(CASE dir WHEN 'out' THEN amount ELSE -amount END) FROM money WHERE kind='supplier' AND party_id=s.id AND void IS NULL),0)`;
export const customerBalance = (db, id) => db.val(`SELECT ${CUSTOMER} FROM customers c WHERE id=?`, id);
export const supplierBalance = (db, id) => db.val(`SELECT ${SUPPLIER} FROM suppliers s WHERE id=?`, id);
export const customersWithBalance = (db) => db.all(`SELECT c.*, ${CUSTOMER} balance, (SELECT max(date) FROM sales WHERE customer_id=c.id) last_sale,
  (SELECT max(date) FROM money WHERE kind='customer' AND dir='in' AND party_id=c.id AND void IS NULL) last_paid FROM customers c ORDER BY c.name`);
export const suppliersWithBalance = (db) => db.all(`SELECT s.*, ${SUPPLIER} balance FROM suppliers s ORDER BY s.name`);

// Which bills are still unpaid, treating every payment as clearing the oldest bill first
export function openBills(db, customer, balance) {
  let left = balance; const out = [];
  if (left <= 0) return out;
  for (const s of db.all('SELECT id,no,date,due_date,total FROM sales WHERE customer_id=? ORDER BY date DESC, id DESC', customer.id)) {
    if (left <= 0) break;
    const amount = Math.min(left, s.total);
    out.unshift({ ...s, amount }); left -= amount;
  }
  if (left > 0) out.unshift({ id: null, no: 'Old balance', date: customer.created_at.slice(0, 10), due_date: customer.created_at.slice(0, 10), amount: left });
  return out;
}
export function receivables(db, today = day()) {
  return customersWithBalance(db).filter((c) => c.balance > 0).map((c) => {
    const bills = openBills(db, c, c.balance), age = [0, 0, 0, 0];
    for (const b of bills) { const d = daysBetween(b.date, today); age[d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3] += b.amount; }
    const overdue = bills.filter((b) => (b.due_date ?? b.date) < today).reduce((a, b) => a + b.amount, 0);
    const promise = promises(db, c.id, today).find((p) => p.status !== 'kept');
    return { ...c, age, overdue, next_due: bills.map((b) => b.due_date ?? b.date).sort()[0], promise };
  }).sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
}
export function promises(db, customerId, today = day()) {
  return db.all('SELECT * FROM promises WHERE customer_id=? ORDER BY id DESC', customerId).map((p) => {
    const paid = db.val("SELECT ifnull(sum(amount),0) FROM money WHERE kind='customer' AND dir='in' AND party_id=? AND id>? AND void IS NULL", customerId, p.after_money_id);
    return { ...p, status: paid >= p.amount ? 'kept' : p.date < today ? 'broken' : 'waiting' };
  });
}
export function addPromise({ db }, b) {
  if (!db.get('SELECT 1 FROM customers WHERE id=?', b.customer_id ?? 0)) fail('Choose a customer');
  const d = date(b.date, 'Promised date');
  if (d < day()) fail('Promised date cannot be in the past');
  return { id: db.insert('promises', { customer_id: b.customer_id, amount: int(b.amount, 'Amount', { min: 1 }), date: d, note: str(b.note, 'Note'), after_money_id: db.val('SELECT ifnull(max(id),0) FROM money'), created_at: now() }) };
}

export function ledger(db, kind, id) {
  const cust = kind === 'customer';
  const party = db.get(`SELECT * FROM ${cust ? 'customers' : 'suppliers'} WHERE id=?`, id) ?? fail('Not found', 404);
  const rows = [
    ...(cust ? db.all("SELECT 'Bill' type, no, date, created_at, total plus, 0 minus, id ref FROM sales WHERE customer_id=?", id)
      : db.all("SELECT 'Purchase' type, no||CASE supplier_invoice WHEN '' THEN '' ELSE ' ('||supplier_invoice||')' END no, received_at date, created_at, total plus, 0 minus, id ref FROM purchases WHERE supplier_id=? AND status='received'", id)),
    ...db.all("SELECT 'Return' type, no, date, created_at, 0 plus, total minus, id ref FROM returns WHERE kind=? AND party_id=?", cust ? 'sale' : 'purchase', id),
    ...db.all(`SELECT id money_id, CASE dir WHEN '${cust ? 'in' : 'out'}' THEN 'Payment' ELSE 'Refund' END||' · '||mode type, no, date, created_at, CASE dir WHEN '${cust ? 'out' : 'in'}' THEN amount ELSE 0 END plus, CASE dir WHEN '${cust ? 'in' : 'out'}' THEN amount ELSE 0 END minus FROM money WHERE kind=? AND party_id=? AND void IS NULL`, kind, id),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at) || b.plus - a.plus);
  let bal = party.opening;
  const entries = rows.map((r) => ({ ...r, balance: (bal += r.plus - r.minus) }));
  return { party, entries, balance: bal, ...(cust ? { promises: promises(db, id), bills: openBills(db, party, bal) } : {}) };
}

export function cashbook(db, from, to) {
  const sum = (where, ...a) => db.all(`SELECT mode, sum(CASE dir WHEN 'in' THEN amount ELSE -amount END) amount FROM money WHERE void IS NULL AND mode<>'exchange' AND ${where} GROUP BY mode`, ...a);
  const opening = Object.fromEntries(MODES.map((m) => [m, 0])), closing = { ...opening };
  opening.cash = db.setting('shop', {}).opening_cash ?? 0;
  for (const r of sum('date<?', from)) opening[r.mode] += r.amount;
  Object.assign(closing, opening);
  for (const r of sum('date BETWEEN ? AND ?', from, to)) closing[r.mode] += r.amount;
  const entries = db.all(`SELECT m.*, u.name user, coalesce(c.name, s.name, e.name, nullif(m.category,''), CASE m.kind WHEN 'customer' THEN 'Walk-in customer' WHEN 'owner' THEN 'Owner' ELSE 'Moved between accounts' END) party
    FROM money m LEFT JOIN customers c ON m.kind='customer' AND c.id=m.party_id LEFT JOIN suppliers s ON m.kind='supplier' AND s.id=m.party_id LEFT JOIN staff e ON m.kind='staff' AND e.id=m.party_id LEFT JOIN users u ON u.id=m.user_id
    WHERE m.mode<>'exchange' AND m.date BETWEEN ? AND ? ORDER BY m.date DESC, m.id DESC`, from, to);
  return { opening, closing, entries, closes: db.all('SELECT d.*, u.name user FROM day_close d LEFT JOIN users u ON u.id=d.user_id WHERE date BETWEEN ? AND ? ORDER BY date DESC', from, to) };
}
export function closeDay(ctx, b) {
  const d = pastDate(b.date), expected = cashbook(ctx.db, d, d).closing.cash, counted = int(b.counted, 'Counted cash');
  ctx.db.run('INSERT INTO day_close VALUES (?,?,?,?,?,?) ON CONFLICT(date) DO UPDATE SET expected=excluded.expected, counted=excluded.counted, note=excluded.note, user_id=excluded.user_id, at=excluded.at', d, expected, counted, str(b.note, 'Note'), ctx.user.id, now());
  return { expected, counted, difference: counted - expected };
}
