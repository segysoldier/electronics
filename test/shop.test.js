import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../lib/db.js';
import { saveUser } from '../lib/auth.js';
import * as catalog from '../lib/catalog.js';
import * as stock from '../lib/stock.js';
import * as sales from '../lib/sales.js';
import * as buy from '../lib/purchases.js';
import * as money from '../lib/money.js';
import * as staff from '../lib/staff.js';
import * as reports from '../lib/reports.js';
import { forecast, insights } from '../lib/insights.js';
import * as wa from '../lib/whatsapp.js';
import * as cctv from '../lib/cctv.js';
import { day, addDays, addMonths, finYear, now, phone, gstin } from '../lib/util.js';

function setup(role = 'owner') {
  const db = openDb(':memory:');
  const id = saveUser(db, { name: 'Boss', username: 'boss', password: 'long-enough', role: 'owner' });
  db.set('shop', { name: 'Test Electricals', state: '07' });
  const ctx = { db, user: { id, role } };
  const cat = (n) => db.val('SELECT id FROM categories WHERE name=?', n);
  const add = (b) => catalog.saveProduct({ db, user: { id, role: 'owner' } }, { unit: 'pcs', ...b, category_id: cat(b.category ?? 'Ceiling & table fans') }).id;
  const customer = (b = {}) => db.insert('customers', { name: 'Ravi', phone: '9876543210', credit_limit: 5000000, state: '07', created_at: now(), ...b });
  const supplier = (b = {}) => db.insert('suppliers', { name: 'Distributor', state: '07', created_at: now(), ...b });
  const p = (i) => stock.product(db, i);
  return { db, ctx, add, customer, supplier, p };
}
// Every bucket must equal what the movement history says
function checkStock(db) {
  for (const p of db.all('SELECT * FROM products')) for (const b of stock.BUCKETS) {
    const v = db.val('SELECT round(ifnull(sum(CASE WHEN dst=? THEN qty ELSE 0 END)-sum(CASE WHEN src=? THEN qty ELSE 0 END),0),3) FROM stock_moves WHERE product_id=?', b, b, p.id);
    assert.equal(p[b], v, `${p.name} ${b}`);
    if (p.track_serial) assert.equal(db.val('SELECT count(*) FROM serials WHERE product_id=? AND status=?', p.id, b), p[b], `${p.name} serials ${b}`);
  }
}

test('dates, phones and GSTIN', () => {
  assert.equal(finYear('2027-03-31'), '26-27'); assert.equal(finYear('2027-04-01'), '27-28');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28'); assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(phone('+91 98765 43210'), '9876543210'); assert.throws(() => phone('12345')); assert.throws(() => gstin('07ABC'));
});

test('a cash bill: tax, stock, profit and numbering', () => {
  const { db, ctx, add, p } = setup();
  const fan = add({ name: 'Fan', price: 236000, cost: 150000, opening: 10 });
  const { id } = sales.createSale(ctx, { items: [{ product_id: fan, qty: 2 }], payments: [{ mode: 'cash', amount: 472000 }] });
  const s = sales.saleDetail(ctx, id).sale;
  assert.deepEqual([s.total, s.taxable, s.cgst, s.sgst, s.igst], [472000, 400000, 36000, 36000, 0]);
  assert.match(s.no, /^INV\/\d\d-\d\d\/00001$/); assert.ok(s.no.length <= 16);
  assert.equal(p(fan).available, 8);
  const r = reports.pnl(db, day(), day());
  assert.deepEqual([r.sales, r.cost, r.gross], [400000, 300000, 100000]);
  assert.equal(money.cashbook(db, day(), day()).closing.cash, 472000);
  checkStock(db);
});

test('bill discount is shared exactly and the total rounds to a rupee', () => {
  const { ctx, add } = setup();
  const items = [999, 3333, 12345].map((price, i) => ({ product_id: add({ name: 'P' + i, price, opening: 5 }), qty: 1 }));
  const q = sales.quote(ctx, { items, discount: 1000 });
  assert.equal(q.discount, 1000); assert.equal(q.lines.reduce((a, l) => a + l.net, 0), 15677);
  assert.equal(q.taxable + q.cgst + q.sgst, 15677); assert.equal(q.total, 15700); assert.equal(q.round_off, 23);
});

test('other-state customer gets IGST', () => {
  const { ctx, add, customer } = setup();
  const q = sales.quote(ctx, { customer_id: customer({ state: '09' }), items: [{ product_id: add({ name: 'Fan', price: 118000, opening: 1 }), qty: 1 }] });
  assert.deepEqual([q.cgst, q.sgst, q.igst], [0, 0, 18000]);
});

test('wire sells by the metre and by the roll', () => {
  const { db, ctx, add, p } = setup();
  const wire = add({ name: 'Wire', category: 'Wires & cables', unit: 'metre', price: 2000, pack_name: 'roll', pack_size: 90, pack_price: 170000, cost: 1500, opening: 200 });
  sales.createSale(ctx, { items: [{ product_id: wire, qty: 12.5 }, { product_id: wire, qty: 1, unit: 'pack' }], payments: [{ mode: 'upi', amount: 195000 }] });
  assert.equal(p(wire).available, 97.5); checkStock(db);
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: wire, qty: 98 }], payments: [{ mode: "cash", amount: 196000 }] }), /only 97.5 metre/);
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: add({ name: 'Bulb', price: 100, opening: 5 }), qty: 1.5 }] }), /whole pcs/);
});

test('a failed bill changes nothing', () => {
  const { db, ctx, add, p } = setup();
  const a = add({ name: 'A', price: 10000, opening: 5 }), b = add({ name: 'B', price: 10000, opening: 1 });
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: a, qty: 2 }, { product_id: b, qty: 2 }], payments: [{ mode: 'cash', amount: 40000 }] }));
  assert.equal(p(a).available, 5); assert.equal(db.val('SELECT count(*) FROM sales'), 0); assert.equal(db.val("SELECT count(*) FROM counters WHERE series='INV'"), 0);
});

test('udhaar: limit, approval, part payment, promise and oldest bill first', () => {
  const { db, ctx, add, customer } = setup();
  const fan = add({ name: 'Fan', price: 100000, opening: 50 }), c = customer({ credit_limit: 250000 });
  const bill = (extra) => sales.createSale(ctx, { customer_id: c, items: [{ product_id: fan, qty: 1 }], ...extra });
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: fan, qty: 1 }] }), /Choose a customer/);
  bill({ date: addDays(day(), -40), due_date: addDays(day(), -25) }); bill({ payments: [{ mode: 'cash', amount: 30000 }] });
  assert.equal(money.customerBalance(db, c), 170000);
  assert.throws(() => bill({}), /CREDIT_LIMIT/);
  assert.throws(() => sales.createSale({ ...ctx, user: { id: 1, role: 'sales' } }, { customer_id: c, items: [{ product_id: fan, qty: 1 }], approve_credit: true }), /Ask the manager/);
  bill({ approve_credit: true });
  assert.equal(money.receivables(db)[0].overdue, 70000, 'the 300 part payment clears the oldest bill first');
  money.addPromise(ctx, { customer_id: c, amount: 70000, date: day() });
  assert.equal(money.promises(db, c)[0].status, 'waiting'); assert.equal(money.promises(db, c, addDays(day(), 1))[0].status, 'broken');
  const r = money.customerPayment(ctx, { customer_id: c, amount: 70000, mode: 'upi' });
  assert.equal(r.balance, 200000); assert.equal(money.promises(db, c)[0].status, 'kept');
  assert.equal(money.receivables(db)[0].overdue, 0); assert.equal(money.ledger(db, 'customer', c).balance, 200000);
  money.voidMoney(ctx, r.id, 'wrong entry'); assert.equal(money.customerBalance(db, c), 270000);
});

test('serial numbers follow each unit from purchase to sale, return and claim', () => {
  const { db, ctx, add, supplier, customer, p } = setup();
  const ac = add({ name: 'AC', category: 'Air conditioners', price: 3540000, track_serial: true, warranty_months: 12 }), s = supplier();
  assert.throws(() => buy.createPurchase(ctx, { supplier_id: s, receive: true, items: [{ product_id: ac, qty: 2, cost: 2500000, serials: ['A1'] }] }), /enter 2 serial/);
  const pur = buy.createPurchase(ctx, { supplier_id: s, receive: true, supplier_invoice: 'X1', items: [{ product_id: ac, qty: 2, cost: 2500000, serials: ['A1', 'A2'] }] }).id;
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: ac, qty: 1, serials: ['ZZ'] }], payments: [{ mode: 'card', amount: 3540000 }] }), /not in stock/);
  const c = customer(), { id } = sales.createSale(ctx, { customer_id: c, items: [{ product_id: ac, qty: 1, serials: ['a1'] }], payments: [{ mode: 'card', amount: 3540000 }] });
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: ac, qty: 1, serials: ['A1'] }], payments: [{ mode: 'card', amount: 3540000 }] }), /already sold/);
  assert.equal(catalog.scan(ctx, 'A2').serial, 'A2');
  const found = sales.searchSold(ctx, 'A1')[0]; assert.equal(found.warranty_until, addMonths(day(), 12));
  sales.addClaim(ctx, { sale_item_id: found.id, serial: 'A1', issue: 'Not cooling' }); assert.equal(db.val('SELECT in_warranty FROM claims'), 1);
  sales.returnSale(ctx, { sale_id: id, items: [{ item_id: found.id, qty: 1, serials: ['A1'], damaged: true }], reason: 'faulty', refund_mode: 'bank' });
  assert.equal(p(ac).damaged, 1); assert.equal(p(ac).cost, 2500000); checkStock(db);
  buy.returnPurchase(ctx, pur, { items: [{ item_id: db.val('SELECT id FROM purchase_items'), qty: 1, damaged: true, serials: ['A1'] }], reason: 'faulty' });
  assert.equal(money.supplierBalance(db, s), 2950000); checkStock(db);
});

test('sales return: full return equals the bill, and udhaar is cleared before cash goes out', () => {
  const { db, ctx, add, customer, p } = setup();
  const a = add({ name: 'A', price: 33333, cost: 20000, opening: 9 }), c = customer();
  const { id } = sales.createSale(ctx, { customer_id: c, items: [{ product_id: a, qty: 3 }], discount: 777, payments: [{ mode: 'cash', amount: 40000 }] });
  const total = db.val('SELECT total FROM sales'), item = db.val('SELECT id FROM sale_items'), back = (qty) => sales.returnSale(ctx, { sale_id: id, items: [{ item_id: item, qty }], reason: 'x', refund_mode: 'cash' });
  assert.equal(back(1).refund, 0); const last = back(2);
  assert.equal(db.val("SELECT sum(total) FROM returns"), total); assert.equal(last.refund, 40000);
  assert.equal(money.customerBalance(db, c), 0); assert.equal(p(a).returned, 3);
  assert.throws(() => back(1), /only 0 left/);
  const r = reports.pnl(db, day(), day()); assert.equal(r.sales, 0); assert.equal(r.gross, 0); assert.equal(r.net, 0);
  assert.equal(reports.gst(db, day(), day()).out_tax, 0); checkStock(db);
});

test('purchase: short delivery, average cost, GST credit and duplicate bill', () => {
  const { db, ctx, add, supplier, p } = setup();
  const a = add({ name: 'A', price: 30000, cost: 10000, opening: 10 }), s = supplier();
  const o = buy.createPurchase(ctx, { supplier_id: s, items: [{ product_id: a, qty: 20, cost: 13000 }] }).id;
  assert.equal(p(a).available, 10); assert.equal(money.supplierBalance(db, s), 0);
  const r = buy.receivePurchase(ctx, o, { supplier_invoice: 'B7', items: [{ item_id: db.val('SELECT id FROM purchase_items'), qty: 10 }], paid: { mode: 'bank', amount: 100000 } });
  assert.equal(r.short.length, 1); assert.equal(r.total, 153400); assert.equal(p(a).cost, 11500); assert.equal(money.supplierBalance(db, s), 53400);
  assert.equal(reports.gst(db, day(), day()).in_tax, 23400);
  assert.throws(() => buy.createPurchase(ctx, { supplier_id: s, supplier_invoice: 'B7', receive: true, items: [{ product_id: a, qty: 1, cost: 1 }] }), /already entered/);
  assert.throws(() => buy.receivePurchase(ctx, o, { items: [] }), /already closed/); checkStock(db);
});

test('reservation holds stock and becomes a bill', () => {
  const { db, ctx, add, customer, p } = setup();
  const a = add({ name: 'A', price: 50000, opening: 2 }), c = customer(), r = stock.reserve(ctx, { customer_id: c, product_id: a, qty: 2 }).id;
  assert.throws(() => sales.createSale(ctx, { items: [{ product_id: a, qty: 1 }], payments: [{ mode: 'cash', amount: 50000 }] }), /only 0/);
  sales.createSale(ctx, { customer_id: c, reservation_id: r, items: [{ product_id: a, qty: 2 }], payments: [{ mode: 'cash', amount: 100000 }] });
  assert.equal(p(a).reserved, 0); assert.equal(p(a).available, 0); checkStock(db);
});

test('stock count and damage reach the profit figure', () => {
  const { db, ctx, add, p } = setup();
  const a = add({ name: 'A', price: 2000, cost: 1000, opening: 10 });
  assert.deepEqual(stock.count(ctx, { rows: [{ product_id: a, counted: 8 }] }).diffs, [{ name: 'A', diff: -2 }]);
  stock.adjust(ctx, { product_id: a, type: 'damage', qty: 1, note: 'broken' }); stock.adjust(ctx, { product_id: a, type: 'scrap', qty: 1, note: 'thrown' });
  assert.equal(p(a).available, 7); assert.equal(reports.pnl(db, day(), day()).stock_loss, 3000); checkStock(db);
});

test('schemes apply by themselves; a salesperson cannot go past the discount limit', () => {
  const { ctx, add } = setup('sales');
  const a = add({ name: 'A', brand: 'Havells', price: 100000, opening: 5 });
  sales.saveScheme(ctx, { name: 'Diwali', kind: 'percent', value: 20, brand: 'havells', starts: day(), ends: day() });
  const q = (b) => sales.quote(ctx, { items: [{ product_id: a, qty: 1, ...b }] });
  assert.equal(q({}).total, 80000); assert.equal(q({}).over_limit, ''); assert.match(q({ discount: 11000 }).over_limit, /manager/); assert.match(q({ price: 85000 }).over_limit, /manager/);
});

test('exchange value counts as payment but not as cash', () => {
  const { db, ctx, add } = setup();
  const a = add({ name: 'TV', price: 2000000, opening: 1 });
  sales.createSale(ctx, { items: [{ product_id: a, qty: 1 }], exchange: { value: 300000, note: 'Old TV' }, payments: [{ mode: 'cash', amount: 1700000 }] });
  assert.equal(money.cashbook(db, day(), day()).closing.cash, 1700000);
});

test('forecast takes the season into account', () => {
  const sold = new Map(Array.from({ length: 90 }, (_, i) => [addDays('2027-04-01', -i - 1), 1]));
  assert.ok(Math.abs(forecast(sold, Array(12).fill(1), '2027-04-01', 30) - 30) < 0.01);
  const summer = [0.2, 0.4, 1, 1.9, 2.6, 2.3, 1.4, 0.9, 0.6, 0.4, 0.2, 0.1];
  assert.ok(forecast(sold, summer, '2027-04-01', 30) > 90);
  const { db, ctx, add } = setup(); const a = add({ name: 'A', price: 1000, cost: 990, min_stock: 5, opening: 6 });
  sales.createSale(ctx, { items: [{ product_id: a, qty: 5 }], payments: [{ mode: 'cash', amount: 5000 }] });
  const i = insights(db); assert.equal(i.restock[0].id, a); assert.equal(i.low_margin[0].id, a);
});

test('WhatsApp: consent, reminder gap, and the official API', async () => {
  const { db, ctx, add, customer } = setup(); const c = customer({ offers_ok: 0 });
  sales.createSale(ctx, { customer_id: c, date: addDays(day(), -30), due_date: addDays(day(), -10), items: [{ product_id: add({ name: 'A', price: 100000, opening: 1 }), qty: 1 }] });
  assert.throws(() => wa.campaign(ctx, { offer: 'Sale' }), /agreed/);
  const [m] = wa.queueReminders(db); assert.equal(wa.queueReminders(db).length, 0);
  assert.match((await wa.send(db, m)).link, /^https:\/\/wa\.me\/919876543210\?text=Namaste%20Ravi/);
  wa.saveWa(ctx, { phone_id: '123', token: 'secret', templates: { reminder: 'udhaar_reminder' } });
  assert.equal(wa.waStatus(db).token, undefined);
  let sent; const ok = await wa.send(db, m, { fetcher: async (u, o) => { sent = { u, ...JSON.parse(o.body) }; return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) }; } });
  assert.equal(ok.status, 'sent'); assert.equal(sent.to, '919876543210'); assert.equal(sent.template.components[0].parameters[1].text, '₹1,000');
  await assert.rejects(wa.send(db, m), /already sent/);
  assert.equal((await wa.send(db, wa.compose(db, { kind: 'reminder', customer_id: c }), { fetcher: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Template paused' } }) }) })).error, 'Template paused');
  db.update('customers', c, { offers_ok: 1 });
  const offer = wa.compose(db, { kind: 'offer', customer_id: c, offer: 'Sale' }); assert.equal((await wa.send(db, offer, { fetcher: () => assert.fail('no template, so it must not go to the API') })).status, 'link');
  const report = (value) => wa.webhook(db, { entry: [{ changes: [{ value }] }] }), now = () => db.val('SELECT status FROM messages WHERE id=?', m);
  report({ statuses: [{ id: 'wamid.1', status: 'read' }] }); report({ statuses: [{ id: 'wamid.1', status: 'delivered' }] }); assert.equal(now(), 'read');
  report({ messages: [{ from: '919876543210', text: { body: 'please stop calling' } }] }); assert.equal(db.val('SELECT offers_ok FROM customers WHERE id=?', c), 1);
  report({ messages: [{ from: '919876543210', text: { body: 'STOP' } }] }); assert.equal(db.val('SELECT offers_ok FROM customers WHERE id=?', c), 0);
});

test('nothing can be added or cancelled once the books are closed', () => {
  const { db, ctx, add, customer } = setup(); const a = add({ name: 'A', price: 1000, opening: 9 }), c = customer(), old = addDays(day(), -40);
  const pay = money.customerPayment(ctx, { customer_id: c, amount: 100, mode: 'cash', date: old });
  db.set('shop', { locked_to: addDays(day(), -30) });
  const items = [{ product_id: a, qty: 1 }], payments = [{ mode: 'cash', amount: 1000 }];
  assert.throws(() => sales.createSale(ctx, { date: old, items, payments }), /books are closed/); assert.throws(() => money.voidMoney(ctx, pay.id, 'x'), /books are closed/);
  assert.throws(() => money.expense(ctx, { category: 'Rent', amount: 5, mode: 'cash', date: addDays(day(), -30) }), /books are closed/);
  sales.createSale(ctx, { items, payments }); sales.createSale(ctx, { date: addDays(day(), -29), items, payments });
});

test('camera events: matched to a bill, otherwise an alert', () => {
  const { db, ctx, add } = setup(); const a = add({ name: 'A', price: 1000, opening: 9 });
  const cam = cctv.saveCamera(ctx, { name: 'Door' }).id, see = (b) => cctv.addEvent(ctx, { camera_id: cam, dir: 'out', product_id: a, ...b }, '/unused');
  assert.equal(see({}).status, 'checking');
  sales.createSale(ctx, { items: [{ product_id: a, qty: 1 }], payments: [{ mode: 'cash', amount: 1000 }] });
  cctv.reconcile(db); see({}); cctv.reconcile(db, Date.now() + 36e5);
  assert.deepEqual(cctv.listEvents(db, {}).map((e) => e.status), ['alert', 'matched']);
  cctv.review(ctx, 2, { review: 'Demo piece moved' }); assert.equal(db.val('SELECT status FROM cctv_events WHERE id=2'), 'cleared');
});

test('one bill covers each product on it, but not more pieces than it lists', () => {
  const { db, ctx, add } = setup(), a = add({ name: 'A', price: 1000, opening: 9 }), b = add({ name: 'B', price: 1000, opening: 9 }), cam = cctv.saveCamera(ctx, { name: 'Door' }).id;
  sales.createSale(ctx, { items: [{ product_id: a, qty: 2 }, { product_id: b, qty: 1 }], payments: [{ mode: 'cash', amount: 3000 }] });
  const see = (product_id) => cctv.addEvent(ctx, { camera_id: cam, dir: 'out', product_id }, '/unused').status;
  assert.deepEqual([see(a), see(a), see(b), see(null), see(b)], ['matched', 'matched', 'matched', 'matched', 'checking']);
});
test('a count is refused if the stock moved while counting', () => {
  const { ctx, add, p } = setup(), a = add({ name: 'A', price: 1000, opening: 9 });
  sales.createSale(ctx, { items: [{ product_id: a, qty: 1 }], payments: [{ mode: 'cash', amount: 1000 }] });
  assert.throws(() => stock.count(ctx, { rows: [{ product_id: a, counted: 9, seen: 9 }] }), /while you were counting/); assert.equal(p(a).available, 8);
});
test('goods sent back at a different price than the average show the gap in profit', () => {
  const { db, ctx, add, supplier } = setup(), a = add({ name: 'A', price: 50000, cost: 10000, opening: 10 }), s = supplier();
  const id = buy.createPurchase(ctx, { supplier_id: s, receive: true, items: [{ product_id: a, qty: 10, cost: 20000 }] }).id;
  buy.returnPurchase(ctx, id, { reason: 'x', items: [{ item_id: db.val('SELECT id FROM purchase_items'), qty: 10 }] });
  assert.equal(money.supplierBalance(db, s), 0); assert.equal(reports.pnl(db, day(), day()).stock_loss, -50000);
});

test('data survives closing and opening the file again', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'erp-')), 's.db'); let db = openDb(file);
  db.insert('suppliers', { name: 'S', created_at: now() }); db.raw.close(); db = openDb(file);
  assert.equal(db.val('SELECT count(*) FROM suppliers'), 1); assert.equal(db.val('SELECT count(*) FROM categories'), 30); db.raw.close();
});

// A finished month: the one before this
const lastMonth = addMonths(day().slice(0, 8) + '01', -1), M = lastMonth.slice(0, 7), DAYS = Number(addDays(addMonths(lastMonth, 1), -1).slice(8)), on = (n) => `${M}-${String(n).padStart(2, '0')}`;
const worker = (ctx, b = {}) => staff.saveStaff(ctx, { name: 'Asha', joined: addMonths(lastMonth, -6), salary: 3000000, ...b }).id;
const salary = (db, id, month = M) => staff.salaries(db, { month }).rows.find((r) => r.id === id);

test('salary: absent and half days are cut, leave and days off are not', () => {
  const { db, ctx } = setup(), id = worker(ctx);
  assert.equal(salary(db, id).total, 3000000);
  [['absent', 1], ['absent', 2], ['half', 3], ['leave', 4], ['off', 5], ['present', 6]].forEach(([status, d]) => staff.mark(ctx, { date: on(d), marks: [{ staff_id: id, status }] }));
  const w = salary(db, id);
  assert.deepEqual([w.paid_days, w.unmarked, w.total], [DAYS - 2.5, DAYS - 6, Math.round((30000 * (DAYS - 2.5)) / DAYS) * 100]);
  staff.mark(ctx, { date: on(1), marks: [{ staff_id: id, status: '' }] });
  assert.equal(salary(db, id).paid_days, DAYS - 1.5);
  assert.throws(() => staff.mark(ctx, { date: addDays(day(), 1), marks: [{ staff_id: id, status: 'present' }] }), /future/);
  assert.throws(() => staff.mark(ctx, { date: on(1), marks: [{ staff_id: id, status: 'late' }] }), /not valid/);
});

test('salary: only the days between joining and leaving are paid', () => {
  const { db, ctx } = setup(), late = worker(ctx, { joined: on(11) }), gone = worker(ctx, { left_on: on(10) }), old = worker(ctx, { left_on: addDays(lastMonth, -1) });
  assert.equal(salary(db, late).paid_days, DAYS - 10); assert.equal(salary(db, gone).paid_days, 10); assert.equal(salary(db, old), undefined);
  assert.throws(() => staff.mark(ctx, { date: on(12), marks: [{ staff_id: gone, status: 'present' }] }), /not working/);
  assert.throws(() => staff.makeSalary(ctx, { staff_id: worker(ctx), month: day().slice(0, 7) }), /after the month is over/);
});

test('commission: before GST, less returns, for the person chosen on the bill', () => {
  const { db, ctx, add } = setup(), fan = add({ name: 'Fan', price: 118000, cost: 50000, opening: 20 });
  const mine = worker(ctx, { user_id: ctx.user.id, commission_pct: 2, salary: 0 }), other = worker(ctx, { name: 'Bala', commission_pct: 1, salary: 0 });
  const sell = (date, qty, x = {}) => sales.createSale(ctx, { date, items: [{ product_id: fan, qty }], payments: [{ mode: 'cash', amount: 118000 * qty }], ...x }).id;
  const a = sell(on(5), 3), b = sell(on(6), 2, { staff_id: other });
  assert.deepEqual([salary(db, mine).sales, salary(db, mine).commission, salary(db, other).commission], [300000, 6000, 2000]);
  sales.returnSale(ctx, { sale_id: a, reason: 'x', refund_mode: 'cash', items: [{ item_id: db.val('SELECT id FROM sale_items WHERE sale_id=?', a), qty: 1 }] });
  assert.equal(salary(db, mine).sales, 300000); assert.equal(salary(db, mine, day().slice(0, 7)).sales, -100000);
  staff.changeSeller(ctx, b, mine);
  assert.deepEqual([salary(db, mine).sales, salary(db, other).sales], [500000, 0]);
  assert.equal(reports.salesBy(db, 'staff', lastMonth, day()).find((r) => r.label === 'Asha').sales, 400000);
  // A made salary fixes the month
  staff.makeSalary(ctx, { staff_id: mine, month: M });
  assert.throws(() => sell(on(7), 1), /already made/); assert.throws(() => staff.changeSeller(ctx, b, other), /already made/); assert.throws(() => staff.mark(ctx, { date: on(1), marks: [{ staff_id: mine, status: 'absent' }] }), /already made/);
  assert.throws(() => sell(day(), 1, { staff_id: worker(ctx, { left_on: on(2) }) }), /not working/);
});

test('advances, salary, payment and profit agree', () => {
  const { db, ctx } = setup(), id = worker(ctx, { opening: 100000 });
  staff.payStaff(ctx, { staff_id: id, amount: 500000, mode: 'cash', date: on(15) });
  assert.equal(staff.staffBalance(db, id), -600000); assert.equal(reports.pnl(db, lastMonth, day()).spent, 0);
  assert.throws(() => staff.makeSalary(ctx, { staff_id: id, month: M, deduction: 100 }), /Note is required/);
  assert.throws(() => staff.makeSalary(ctx, { staff_id: id, month: M, deduction: 3000100, note: 'x' }), /more than the pay/);
  const slip = staff.makeSalary(ctx, { staff_id: id, month: M, bonus: 200000, deduction: 50000, note: 'Festival bonus, broken glass' });
  assert.equal(slip.total, 3150000); assert.throws(() => staff.makeSalary(ctx, { staff_id: id, month: M }), /already made/);
  assert.equal(staff.payStaff(ctx, { staff_id: id, amount: 2550000, mode: 'bank' }).balance, 0);
  assert.equal(staff.staffLedger(db, id).balance, 0); assert.equal(staff.listStaff(db)[0].balance, 0);
  const p = reports.pnl(db, lastMonth, day()); assert.deepEqual([p.spent, p.net], [3150000, -3150000]);
  assert.equal(money.cashbook(db, lastMonth, day()).entries.find((e) => e.kind === 'staff').party, 'Asha');
  // A later rise does not change a salary already made; cancelling frees the month
  staff.saveStaff(ctx, { name: 'Asha', joined: addMonths(lastMonth, -6), salary: 9000000 }, id);
  assert.equal(salary(db, id).total, 3150000);
  staff.voidSalary(ctx, slip.id, 'Wrong days'); assert.equal(salary(db, id).total, 9000000); assert.equal(reports.pnl(db, lastMonth, day()).spent, 0);
  assert.deepEqual(staff.makeAll(ctx, { month: M }).count, 1); assert.equal(staff.makeAll(ctx, { month: M }).count, 0);
  db.set('shop', { ...db.setting('shop'), locked_to: addDays(addMonths(lastMonth, 1), -1) });
  assert.throws(() => staff.voidSalary(ctx, staff.salaries(db, { month: M }).rows[0].slip_id, 'x'), /closed/);
});

test('one sign-in belongs to one person, and a manager cannot cancel staff payments', () => {
  const { db, ctx } = setup(), id = worker(ctx, { user_id: ctx.user.id });
  assert.throws(() => worker(ctx, { name: 'Bala', user_id: ctx.user.id }), /already belongs to Asha/); assert.throws(() => worker(ctx, { user_id: 99 }), /not found/); assert.throws(() => worker(ctx, { left_on: '2000-01-01' }), /before/);
  const pay = staff.payStaff(ctx, { staff_id: id, amount: 100, mode: 'cash' });
  assert.throws(() => money.voidMoney({ db, user: { id: 1, role: 'manager' } }, pay.id, 'x'), /owner or accountant/);
  money.voidMoney({ db, user: { id: 1, role: 'accountant' } }, pay.id, 'x'); assert.equal(staff.staffBalance(db, id), 0);
});
