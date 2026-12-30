import { fail, num, str, oneOf, now, round3, date } from './util.js';

export const BUCKETS = ['available', 'reserved', 'damaged', 'returned'];
const WHOLE = ['pcs', 'box', 'set', 'pair', 'bundle', 'roll'];
export const UNITS = [...WHOLE, 'metre', 'feet', 'kg', 'litre'];

export const product = (db, id) => db.get('SELECT * FROM products WHERE id=?', id) ?? fail('Product not found', 404);
export function quantity(p, v, label = 'Quantity') {
  const q = num(v, label, { min: 0.001, max: 1e6 });
  if (round3(q) !== q) fail(`${label} can have at most 3 decimals`);
  if (WHOLE.includes(p.unit) && !Number.isInteger(q)) fail(`${p.name} is counted in whole ${p.unit}`);
  return q;
}
export function serialList(p, v, qty) {
  if (!p.track_serial) return [];
  const list = (Array.isArray(v) ? v : String(v ?? '').split(/[\n,]+/)).map((s) => String(s).trim()).filter(Boolean);
  if (new Set(list.map((s) => s.toLowerCase())).size !== list.length) fail(`${p.name}: the same serial number is entered twice`);
  if (list.length !== qty) fail(`${p.name}: enter ${qty} serial number${qty === 1 ? '' : 's'} (${list.length} given)`);
  if (list.some((s) => s.length > 60)) fail('Serial number is too long');
  return list;
}

// The only place stock changes. src/dst is a bucket, or null for outside the shop.
export function move(ctx, p, { qty, src = null, dst = null, type, ref = null, note = '', serials = [], out = 'sold', link = {}, from = null }) {
  const { db } = ctx;
  qty = round3(qty);
  if (src) {
    const have = db.val(`SELECT ${src} FROM products WHERE id=?`, p.id);
    if (round3(have) < qty) fail(`${p.name}: only ${round3(have)} ${p.unit} ${src}`);
    db.run(`UPDATE products SET ${src}=round(${src}-?,3) WHERE id=?`, qty, p.id);
  }
  if (dst) db.run(`UPDATE products SET ${dst}=round(${dst}+?,3) WHERE id=?`, qty, p.id);
  for (const serial of serials) {
    const row = db.get('SELECT * FROM serials WHERE product_id=? AND serial=?', p.id, serial);
    const need = src ?? from; // where this unit must be now
    if (need ? row?.status !== need : row && BUCKETS.concat('sold').includes(row.status)) {
      fail(row ? `Serial ${serial} is ${row.status === 'sold' ? 'already sold' : row.status}` : `Serial ${serial} is not in stock`);
    }
    if (row) db.update('serials', row.id, { status: dst ?? out, ...link });
    else db.insert('serials', { product_id: p.id, serial, status: dst ?? out, ...link });
  }
  db.insert('stock_moves', { at: now(), product_id: p.id, qty, src, dst, type, ref_id: ref, cost: p.cost, note, user_id: ctx.user?.id ?? null });
}

// Weighted average cost across everything on the shelf
export function receiveAt(ctx, p, qty, cost, opts) {
  const held = p.available + p.reserved + p.damaged + p.returned;
  const avg = Math.round(((held * p.cost + qty * cost) / (held + qty)) * 1e4) / 1e4;
  move(ctx, { ...p, cost }, { qty, dst: 'available', ...opts });
  ctx.db.update('products', p.id, { cost: avg });
}

const ADJUST = {
  damage: ['available', 'damaged'], repair: ['damaged', 'available'], restock: ['returned', 'available'], reject: ['returned', 'damaged'],
  scrap: ['damaged', null], found: [null, 'available'], missing: ['available', null],
};
export function adjust(ctx, b) {
  const p = product(ctx.db, b.product_id);
  const [src, dst] = ADJUST[oneOf(b.type, Object.keys(ADJUST), 'Change')];
  const qty = quantity(p, b.qty);
  ctx.db.tx(() => move(ctx, p, { qty, src, dst, type: b.type, note: str(b.note, 'Reason', { required: true }), serials: serialList(p, b.serials, qty), out: b.type }));
}

// Physical count: set each product to what was counted on the shelf
export function count(ctx, b) {
  const { db } = ctx, diffs = [];
  db.tx(() => {
    for (const row of b.rows ?? []) {
      const p = product(db, row.product_id), counted = num(row.counted, 'Counted quantity', { max: 1e6 });
      if (counted) quantity(p, counted, 'Counted quantity');
      if (row.seen != null && round3(row.seen) !== p.available) fail(`${p.name} changed from ${round3(row.seen)} to ${p.available} while you were counting. Count it again.`);
      const diff = round3(counted - p.available);
      if (diff && p.track_serial) fail(`${p.name} is tracked by serial number. Use "Change stock" and enter the serials that are missing or found.`);
      if (diff) { move(ctx, p, { qty: Math.abs(diff), ...(diff > 0 ? { dst: 'available', type: 'found' } : { src: 'available', type: 'missing' }), note: 'Stock count' }); diffs.push({ name: p.name, diff }); }
      db.update('products', p.id, { counted_at: now() });
    }
  });
  return { diffs };
}

export function reserve(ctx, b) {
  const { db } = ctx, p = product(db, b.product_id), qty = quantity(p, b.qty), serials = serialList(p, b.serials, qty);
  if (!db.get('SELECT 1 FROM customers WHERE id=?', b.customer_id ?? 0)) fail('Choose a customer');
  return db.tx(() => {
    const id = db.insert('reservations', { customer_id: b.customer_id, product_id: p.id, qty, serials: JSON.stringify(serials), until: date(b.until, 'Keep until', null), note: str(b.note, 'Note'), created_at: now() });
    move(ctx, p, { qty, src: 'available', dst: 'reserved', type: 'reserve', ref: id, serials });
    return { id };
  });
}
export function release(ctx, id, status = 'released') {
  const { db } = ctx, r = db.get("SELECT * FROM reservations WHERE id=? AND status='open'", id) ?? fail('This reservation is already closed');
  db.tx(() => {
    move(ctx, product(db, r.product_id), { qty: r.qty, src: 'reserved', dst: 'available', type: 'release', ref: id, serials: JSON.parse(r.serials) });
    db.update('reservations', id, { status });
  });
  return r;
}
