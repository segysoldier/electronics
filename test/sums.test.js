// Hundreds of random entries, checked against rules that must hold for any shop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { day, addDays, round3 } from '../lib/util.js';
import { saveUser } from '../lib/auth.js';
import { saveProduct } from '../lib/catalog.js';
import * as stock from '../lib/stock.js';
import * as sales from '../lib/sales.js';
import * as buy from '../lib/purchases.js';
import * as money from '../lib/money.js';
import * as reports from '../lib/reports.js';

function world(seed) {
  const db = openDb(':memory:'), ctx = { db, user: { id: saveUser(db, { name: 'B', username: 'b', password: 'long-enough', role: 'owner' }), role: 'owner' } };
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[int(0, a.length - 1)];
  db.set('shop', { name: 'S', state: '07', opening_cash: 500000 });
  const cats = db.all('SELECT * FROM categories'), rates = [0, 5, 18, 28, 12.5]; let sn = 0;
  const products = Array.from({ length: 9 }, (_, i) => { const wire = i === 7, track_serial = i === 8, opening = track_serial ? 3 : int(0, 40); return saveProduct(ctx, { name: 'P' + i, category_id: pick(cats).id, price: int(100, 900000), cost: int(50, 700000) + (wire ? .37 : 0), gst_rate: rates[i % 5], unit: wire ? 'metre' : 'pcs', ...(wire ? { pack_name: 'roll', pack_size: 90 } : {}), track_serial, opening, serials: track_serial ? Array.from({ length: opening }, () => 'S' + ++sn) : [] }).id; });
  const at = `${addDays(day(), -400)} 10:00:00`, customers = ['07', '09', ''].map((state, i) => db.insert('customers', { name: 'C' + i, phone: '900000000' + i, state, credit_limit: 1e12, opening: i * 12345, created_at: at })), suppliers = ['07', '27'].map((state, i) => db.insert('suppliers', { name: 'S' + i, state, opening: i * 54321, created_at: at }));
  return { db, ctx, rnd, int, pick, products, customers, suppliers, serial: () => 'S' + ++sn, opening: stockValue(db), start: customers.reduce((a, _, i) => a + i * 12345, 0) - 54321 };
}
const stockValue = (db) => db.val('SELECT sum((available+reserved+damaged+returned)*cost) FROM products');
const free = (db, p, where = 'available', n = 1) => db.all('SELECT serial FROM serials WHERE product_id=? AND status=? LIMIT ?', p.id, where, n).map((r) => r.serial);

function step(w) {
  const { db, ctx, rnd, int, pick } = w, p = db.get('SELECT * FROM products WHERE id=?', pick(w.products)), date = addDays(day(), -int(0, 380)), amount = int(1, 500000), mode = pick(money.MODES), qtyOf = (max) => p.unit === 'metre' ? round3(Math.max(.001, rnd() * max)) : int(1, Math.max(1, max));
  const act = pick(['sale', 'sale', 'sale', 'sale', 'return', 'return', 'buy', 'buy', 'buyback', 'pay', 'pay', 'supplier', 'expense', 'owner', 'adjust', 'count', 'reserve', 'release', 'void']);
  if (act === 'sale') {
    const lines = Array.from({ length: int(1, 4) }, () => pick(w.products)).filter((x, i, a) => a.indexOf(x) === i).map((id) => { const q = db.get('SELECT * FROM products WHERE id=?', id), qty = q.unit === 'metre' ? round3(rnd() * q.available * .4) : Math.min(q.available, int(1, 5)); return { product_id: id, qty, serials: q.track_serial ? free(db, q, 'available', qty) : [], discount: rnd() < .3 ? int(0, Math.floor(q.price * qty * .2)) : 0 }; }).filter((l) => l.qty > 0);
    if (!lines.length) return act;
    const b = { items: lines, customer_id: pick([null, ...w.customers]), date, discount: rnd() < .4 ? int(0, 99) : 0 }, total = sales.quote(ctx, b).total, ex = rnd() < .15 ? Math.min(total, int(1, 50000)) : 0, paid = b.customer_id ? int(0, total - ex) : total - ex;
    sales.createSale(ctx, { ...b, exchange: ex ? { value: ex, note: 'old' } : undefined, payments: [{ mode, amount: Math.floor(paid / 2) }, { mode: 'cash', amount: paid - Math.floor(paid / 2) }] });
  } else if (act === 'return') {
    const i = db.get('SELECT i.*, s.customer_id FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE i.returned<i.qty ORDER BY random() LIMIT 1'); if (!i) return act;
    const left = round3(i.qty - i.returned), q = db.get('SELECT * FROM products WHERE id=?', i.product_id), qty = rnd() < .5 ? left : q.unit === 'metre' ? Math.max(.001, round3(left * rnd())) : int(1, left);
    sales.returnSale(ctx, { sale_id: i.sale_id, reason: 'r', refund_mode: i.customer_id && rnd() < .5 ? 'adjust' : mode, items: [{ item_id: i.id, qty, damaged: rnd() < .4, serials: q.track_serial ? JSON.parse(i.serials).filter((s) => db.get("SELECT 1 FROM serials WHERE product_id=? AND serial=? AND status='sold' AND sale_id=?", q.id, s, i.sale_id)).slice(0, qty) : [] }] });
  } else if (act === 'buy') {
    const qty = p.unit === 'metre' ? 90 : int(1, 12), id = buy.createPurchase(ctx, { supplier_id: pick(w.suppliers), date, items: [{ product_id: p.id, qty: p.unit === 'metre' ? 1 : qty, unit: p.unit === 'metre' ? 'pack' : 'base', cost: int(50, 700000) }] }).id;
    if (rnd() < .1) return buy.cancelPurchase(ctx, id), act;
    const got = rnd() < .2 ? int(1, qty) : qty; buy.receivePurchase(ctx, id, { date, items: [{ item_id: db.val('SELECT id FROM purchase_items WHERE purchase_id=?', id), qty: got, serials: p.track_serial ? Array.from({ length: got }, w.serial) : [] }], paid: rnd() < .5 ? { mode, amount } : null });
  } else if (act === 'buyback') {
    const i = db.get("SELECT i.* FROM purchase_items i JOIN purchases u ON u.id=i.purchase_id JOIN products p ON p.id=i.product_id WHERE u.status='received' AND i.returned<i.received AND p.track_serial=0 AND p.available>=1 ORDER BY random() LIMIT 1"); if (!i) return act;
    buy.returnPurchase(ctx, i.purchase_id, { reason: 'x', items: [{ item_id: i.id, qty: 1 > i.received - i.returned ? round3(i.received - i.returned) : 1 }] });
  } else if (act === 'pay') money.customerPayment(ctx, { customer_id: pick(w.customers), amount, mode, date });
  else if (act === 'supplier') money.supplierPayment(ctx, { supplier_id: pick(w.suppliers), amount, mode, date, refund: rnd() < .1 });
  else if (act === 'expense') money.expense(ctx, { amount, mode, date, category: 'Rent' });
  else if (act === 'owner') money.ownerMoney(ctx, { type: pick(['invest', 'withdraw', 'transfer', 'income']), amount, mode: 'cash', to: 'bank', date });
  else if (act === 'adjust') { const type = pick(['damage', 'repair', 'restock', 'reject', 'scrap', 'missing', 'found']), from = { damage: 'available', repair: 'damaged', restock: 'returned', reject: 'returned', scrap: 'damaged', missing: 'available' }[type], qty = from ? Math.min(p[from], qtyOf(3)) : qtyOf(3); if (qty > 0) stock.adjust(ctx, { product_id: p.id, type, qty, note: 'n', serials: p.track_serial ? (from ? free(db, p, from, qty) : Array.from({ length: qty }, w.serial)) : [] }); }
  else if (act === 'count') { if (!p.track_serial) stock.count(ctx, { rows: [{ product_id: p.id, counted: Math.max(0, round3(p.available + int(-2, 2))), seen: p.available }] }); }
  else if (act === 'reserve') { if (p.available >= 1) stock.reserve(ctx, { customer_id: pick(w.customers), product_id: p.id, qty: 1, serials: p.track_serial ? free(db, p) : [] }); }
  else if (act === 'release') { const r = db.val("SELECT id FROM reservations WHERE status='open' ORDER BY random() LIMIT 1"); if (r) stock.release(ctx, r); }
  else if (act === 'void') { const m = db.val("SELECT id FROM money WHERE void IS NULL AND ref_type IS NOT 'return' AND NOT (ref_type IS 'sale' AND party_id IS NULL) ORDER BY random() LIMIT 1"); if (m) money.voidMoney(ctx, m, 'v'); }
  return act;
}

function check(w, steps) {
  const { db } = w, all = ['2000-01-01', day()], near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} and ${b}`);
  for (const p of db.all('SELECT * FROM products')) for (const b of stock.BUCKETS) {
    assert.ok(p[b] >= 0); near(db.val('SELECT ifnull(sum(CASE WHEN dst=? THEN qty ELSE 0 END - CASE WHEN src=? THEN qty ELSE 0 END),0) FROM stock_moves WHERE product_id=?', b, b, p.id), p[b], 1e-6, `${p.name} ${b} against its movements`);
    if (p.track_serial) assert.equal(db.val('SELECT count(*) FROM serials WHERE product_id=? AND status=?', p.id, b), p[b], `${b} serials`);
  }
  for (const s of db.all('SELECT * FROM sales')) {
    const i = db.get('SELECT sum(net) net, sum(taxable) taxable, sum(tax) tax, sum(gross) gross, sum(discount) discount FROM sale_items WHERE sale_id=?', s.id);
    assert.equal(i.taxable, s.taxable); assert.equal(i.tax, s.cgst + s.sgst + s.igst); assert.equal(i.net + s.round_off, s.total); assert.equal(i.gross - i.discount, i.net); assert.equal(s.cgst, s.sgst); assert.ok(!(s.cgst && s.igst)); assert.equal(s.total % 100, 0); assert.ok(Math.abs(s.round_off) <= 50);
    const r = db.get("SELECT ifnull(sum(total),0) total, ifnull(sum(taxable),0) taxable, ifnull(sum(cgst+sgst+igst),0) tax FROM returns WHERE kind='sale' AND ref_id=?", s.id); assert.ok(r.total <= s.total);
    if (!db.get('SELECT 1 FROM sale_items WHERE sale_id=? AND returned<qty', s.id)) assert.deepEqual([r.total, r.taxable, r.tax], [s.total, s.taxable, i.tax], 'a full return undoes the bill exactly');
  }
  const cust = money.customersWithBalance(db), sup = money.suppliersWithBalance(db);
  for (const c of cust) { assert.equal(money.ledger(db, 'customer', c.id).balance, c.balance); assert.equal(money.openBills(db, c, c.balance).reduce((a, b) => a + b.amount, 0), Math.max(0, c.balance)); }
  for (const s of sup) assert.equal(money.ledger(db, 'supplier', s.id).balance, s.balance);
  const p = reports.pnl(db, ...all), g = reports.gst(db, ...all), book = money.cashbook(db, ...all);
  for (const by of ['product', 'category', 'customer', 'day', 'month', 'staff']) { const r = reports.salesBy(db, by, ...all); assert.equal(r.reduce((a, x) => a + x.sales, 0), p.sales, `sales by ${by}`); near(r.reduce((a, x) => a + x.profit, 0), p.gross, steps + r.length, `profit by ${by}`); }
  assert.equal(g.output.reduce((a, r) => a + r.taxable, 0), p.sales); assert.equal(g.hsn.reduce((a, r) => a + r.tax, 0), g.out_tax); assert.equal(g.register.reduce((a, r) => a + r.cgst + r.sgst + r.igst, 0), g.out_tax);
  // Everything the shop has, less what it owes, must equal what was put in plus the profit
  const cash = Object.values(book.closing).reduce((a, b) => a + b, 0), owner = db.val("SELECT ifnull(sum(CASE dir WHEN 'in' THEN amount ELSE -amount END),0) FROM money WHERE kind='owner' AND void IS NULL");
  const has = cash + cust.reduce((a, c) => a + c.balance, 0) - sup.reduce((a, s) => a + s.balance, 0) + stockValue(db) - g.payable, should = 500000 + w.start + w.opening + owner + p.net;
  near(has, should, 50, 'balance sheet');
}

for (const seed of [1, 22, 333, 4444, 55555]) test(`books agree after 400 random entries (${seed})`, () => {
  const w = world(seed), log = []; w.db.raw.exec('PRAGMA synchronous=OFF');
  for (let i = 1; i <= 400; i++) { log.push(step(w)); if (i % 40 === 0) try { check(w, i); } catch (e) { e.message += `\nafter ${log.slice(-40).join(' ')}`; throw e; } }
});
