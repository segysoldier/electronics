import { fail, str, num, int, date, day, now, round3 } from './util.js';
import { product, quantity, serialList, receiveAt, move } from './stock.js';
import { addMoney, MODES } from './money.js';
import { sameState, proportion } from './sales.js';
import { openDay, shop } from './db.js';

const getPurchase = (db, id) => db.get('SELECT * FROM purchases WHERE id=?', id ?? 0) ?? fail('Purchase not found', 404);
function totals(db, p, field) {
  const s = db.get('SELECT * FROM suppliers WHERE id=?', p.supplier_id), inter = !sameState(shop(db).state, s.state);
  let taxable = 0, tax = 0;
  for (const i of db.all('SELECT * FROM purchase_items WHERE purchase_id=?', p.id)) {
    const t = Math.round(i[field] * i.cost), half = Math.round((t * i.gst_rate) / 200);
    db.update('purchase_items', i.id, { taxable: t, tax: 2 * half }); taxable += t; tax += 2 * half;
  }
  const net = taxable + tax;
  return { taxable, cgst: inter ? 0 : tax / 2, sgst: inter ? 0 : tax / 2, igst: inter ? tax : 0, total: Math.round(net / 100) * 100 };
}

export function createPurchase(ctx, b) {
  const { db } = ctx;
  const s = db.get('SELECT * FROM suppliers WHERE id=?', b.supplier_id ?? 0) ?? fail('Choose a supplier');
  if (!b.items?.length || b.items.length > 300) fail('Add at least one item');
  const on = date(b.date, 'Date', day());
  if (on > day()) fail('Date cannot be in the future');
  return db.tx(() => {
    const id = db.insert('purchases', { no: db.nextNo('PUR', on), supplier_id: s.id, supplier_invoice: str(b.supplier_invoice, 'Supplier bill number'), date: on, status: 'ordered', note: str(b.note, 'Note'), user_id: ctx.user.id, created_at: now() });
    const receipt = [];
    for (const it of b.items) {
      const p = product(db, it.product_id), pack = it.unit === 'pack' ? p.pack_size || fail(`${p.name} has no pack size`) : 1;
      const qty = quantity(p, round3(num(it.qty, 'Quantity') * pack));
      const item = db.insert('purchase_items', { purchase_id: id, product_id: p.id, ordered: qty, cost: Math.round((num(it.cost, 'Purchase price', { max: 1e12 }) / pack) * 1e4) / 1e4, gst_rate: it.gst_rate == null || it.gst_rate === '' ? p.gst_rate : num(it.gst_rate, 'GST rate', { max: 100 }) });
      receipt.push({ item_id: item, qty, serials: it.serials });
    }
    db.update('purchases', id, totals(db, getPurchase(db, id), 'ordered'));
    if (b.receive) receivePurchase(ctx, id, { items: receipt, date: on, supplier_invoice: b.supplier_invoice, paid: b.paid });
    return { id };
  });
}

export function receivePurchase(ctx, id, b) {
  const { db } = ctx;
  return db.tx(() => {
    const pur = getPurchase(db, id);
    if (pur.status !== 'ordered') fail('This order is already closed');
    const on = date(b.date, 'Date', day()), bill = str(b.supplier_invoice, 'Supplier bill number') || pur.supplier_invoice;
    if (openDay(db, on) > day()) fail('Date cannot be in the future');
    if (bill && db.get("SELECT 1 FROM purchases WHERE supplier_id=? AND supplier_invoice=? AND status='received' AND id<>?", pur.supplier_id, bill, id)) fail(`Supplier bill ${bill} is already entered`);
    let any = 0;
    for (const it of b.items ?? []) {
      const i = db.get('SELECT * FROM purchase_items WHERE id=? AND purchase_id=?', it.item_id, id) ?? fail('Item is not on this order');
      if (!Number(it.qty)) continue;
      const p = product(db, i.product_id), qty = quantity(p, it.qty);
      if (i.received) fail('The same item is listed twice');
      receiveAt(ctx, p, qty, i.cost, { type: 'purchase', ref: id, serials: serialList(p, it.serials, qty), link: { purchase_id: id } });
      db.update('purchase_items', i.id, { received: qty }); any++;
    }
    if (!any) fail('Enter what was received');
    db.update('purchases', id, { status: 'received', received_at: on, supplier_invoice: bill });
    const t = totals(db, pur, 'received');
    db.update('purchases', id, t);
    const paid = int(b.paid?.amount, 'Paid amount');
    if (paid) addMoney(ctx, { dir: 'out', mode: MODES.includes(b.paid.mode) ? b.paid.mode : fail('Payment mode is not valid'), amount: paid, date: on, kind: 'supplier', party_id: pur.supplier_id, ref_type: 'purchase', ref_id: id });
    const short = db.all('SELECT p.name, i.ordered, i.received FROM purchase_items i JOIN products p ON p.id=i.product_id WHERE purchase_id=? AND received<>ordered', id);
    return { id, total: t.total, short };
  });
}
export function cancelPurchase({ db }, id) {
  if (getPurchase(db, id).status !== 'ordered') fail('Only an order that has not arrived can be cancelled');
  db.update('purchases', id, { status: 'cancelled' });
}

export function returnPurchase(ctx, id, b) {
  const { db } = ctx;
  return db.tx(() => {
    const pur = getPurchase(db, id), on = day(), rows = [];
    if (pur.status !== 'received') fail('Nothing was received on this order');
    for (const it of b.items ?? []) {
      if (!Number(it.qty)) continue;
      const i = db.get('SELECT * FROM purchase_items WHERE id=? AND purchase_id=?', it.item_id, id) ?? fail('Item is not on this purchase');
      const p = product(db, i.product_id), qty = quantity(p, it.qty);
      if (qty > round3(i.received - i.returned)) fail(`${p.name}: only ${round3(i.received - i.returned)} left to return`);
      const serials = serialList(p, it.serials, qty);
      for (const s of serials) if (!db.get('SELECT 1 FROM serials WHERE product_id=? AND serial=? AND purchase_id=?', p.id, s, id)) fail(`Serial ${s} did not come on this purchase`);
      rows.push({ i, p, qty, serials, taxable: proportion(i.taxable, i.received, i.returned, qty), tax: proportion(i.tax, i.received, i.returned, qty), src: it.damaged ? 'damaged' : 'available' });
      db.update('purchase_items', i.id, { returned: round3(i.returned + qty) });
    }
    if (!rows.length) fail('Choose what is being returned');
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0), tax = sum('tax'), cgst = pur.igst ? 0 : Math.round(tax / 2);
    const ret = db.insert('returns', { no: db.nextNo('DBN', on), kind: 'purchase', ref_id: id, party_id: pur.supplier_id, date: on, taxable: sum('taxable'), cgst, sgst: pur.igst ? 0 : tax - cgst, igst: pur.igst ? tax : 0, total: Math.round((sum('taxable') + tax) / 100) * 100,
      cost: Math.round(rows.reduce((a, r) => a + r.p.cost * r.qty, 0)), reason: str(b.reason, 'Reason', { required: true }), user_id: ctx.user.id, created_at: now() });
    for (const r of rows) {
      move(ctx, r.p, { qty: r.qty, src: r.src, type: 'purchase return', ref: ret, serials: r.serials, out: 'sent back' });
      db.insert('return_items', { return_id: ret, item_id: r.i.id, product_id: r.p.id, qty: r.qty, gst_rate: r.i.gst_rate, taxable: r.taxable, tax: r.tax, serials: JSON.stringify(r.serials) });
    }
    return { id: ret };
  });
}
export function purchaseDetail({ db }, id) {
  const p = getPurchase(db, id);
  return { purchase: p, supplier: db.get('SELECT * FROM suppliers WHERE id=?', p.supplier_id), returns: db.all("SELECT * FROM returns WHERE kind='purchase' AND ref_id=?", id),
    items: db.all('SELECT i.*, p.name, p.unit, p.sku, p.track_serial, p.brand FROM purchase_items i JOIN products p ON p.id=i.product_id WHERE purchase_id=?', id) };
}
