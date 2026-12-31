import { fail, str, int, num, date, day, now, addDays, addMonths, round3 } from './util.js';
import { product, quantity, serialList, move, release } from './stock.js';
import { addMoney, customerBalance, MODES } from './money.js';
import { pickSeller, sellerOn } from './staff.js';
import { shop } from './db.js';
import { can } from './auth.js';

const get = (db, table, id, what) => db.get(`SELECT * FROM ${table} WHERE id=?`, id ?? 0) ?? fail(`${what} not found`, 404);
export const activeSchemes = (db, on = day()) => db.all('SELECT * FROM schemes WHERE active=1 AND ? BETWEEN starts AND ends', on);
function schemeFor(schemes, p, qty, gross) {
  let best = { off: 0, name: '' };
  for (const s of schemes) {
    if ((s.product_id && s.product_id !== p.id) || (s.category_id && s.category_id !== p.category_id) || (s.brand && s.brand.toLowerCase() !== p.brand.toLowerCase()) || qty < s.min_qty) continue;
    const off = Math.min(gross, s.kind === 'percent' ? Math.round((gross * s.value) / 100) : Math.round(s.value * qty));
    if (off > best.off) best = { off, name: s.name };
  }
  return best;
}
export const sameState = (a, b) => !a || !b || a === b;
// Prices already include GST; CGST and SGST must come out equal
export function splitTax(net, rate) {
  const half = Math.round((net * rate) / (200 + 2 * rate));
  return { taxable: net - 2 * half, tax: 2 * half };
}

// The one place a bill is worked out. The billing screen shows this, and saving a bill uses it again.
export function quote(ctx, b) {
  const { db, user } = ctx, cfg = shop(db);
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 200) fail('Add at least one item');
  const customer = b.customer_id ? get(db, 'customers', b.customer_id, 'Customer') : null;
  const schemes = b.no_schemes ? [] : activeSchemes(db);
  let list = 0, given = 0;
  const lines = b.items.map((it) => {
    const p = product(db, it.product_id), pack = it.unit === 'pack';
    if (!p.active) fail(`${p.name} is no longer sold`);
    if (pack && !p.pack_size) fail(`${p.name} has no pack size`);
    const count = pack ? num(it.qty, 'Quantity', { min: 0.001 }) : quantity(p, it.qty);
    const qty = quantity(p, round3(pack ? count * p.pack_size : count));
    const listPrice = pack ? p.pack_price || Math.round(p.price * p.pack_size) : p.price;
    const price = it.price == null ? listPrice : int(it.price, 'Price');
    const gross = Math.round(price * count), scheme = schemeFor(schemes, p, qty, gross), own = int(it.discount, 'Discount');
    if (own + scheme.off > gross) fail(`${p.name}: discount is more than the price`);
    if (p.mrp && price > (pack ? p.mrp * p.pack_size : p.mrp)) fail(`${p.name}: price is above MRP`);
    list += Math.round(listPrice * count); given += Math.round((listPrice - price) * count) + own;
    return { p, count, qty, pack: pack ? p.pack_name : '', price, gross, scheme: scheme.name, scheme_off: scheme.off, discount: own + scheme.off, serials: it.serials };
  });
  const before = lines.reduce((a, l) => a + l.gross - l.discount, 0);
  const extra = int(b.discount, 'Bill discount');
  if (extra > before) fail('Bill discount is more than the bill');
  let run = 0, shared = 0;
  for (const l of lines) { // share the bill discount so the parts add up exactly
    run += l.gross - l.discount;
    const upto = before ? Math.round((extra * run) / before) : 0;
    l.discount += upto - shared; shared = upto;
    l.net = l.gross - l.discount;
    Object.assign(l, splitTax(l.net, l.p.gst_rate));
  }
  const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
  const net = sum('net'), tax = sum('tax'), total = Math.round(net / 100) * 100, inter = !sameState(cfg.state, customer?.state);
  const cost = Math.round(lines.reduce((a, l) => a + l.p.cost * l.qty, 0));
  const pct = list ? ((given + extra) / list) * 100 : 0;
  return {
    lines, customer, gross: sum('gross'), discount: sum('discount'), taxable: sum('taxable'), cgst: inter ? 0 : tax / 2, sgst: inter ? 0 : tax / 2, igst: inter ? tax : 0,
    round_off: total - net, total, cost, over_limit: pct > cfg.max_discount_pct + 0.001 && !can(user, 'credit') ? `Discount above ${cfg.max_discount_pct}% needs the manager` : '',
    below_cost: can(user, 'cost') ? lines.filter((l) => l.taxable < l.p.cost * l.qty).map((l) => l.p.name) : [],
  };
}
export const publicQuote = (ctx, b) => {
  const { lines, customer, cost, ...q } = quote(ctx, b);
  return { ...q, ...(can(ctx.user, 'cost') ? { profit: q.taxable - cost } : {}), balance: customer ? customerBalance(ctx.db, customer.id) : 0, credit_limit: customer?.credit_limit ?? 0,
    lines: lines.map((l) => ({ product_id: l.p.id, qty: l.qty, gross: l.gross, discount: l.discount, scheme: l.scheme, scheme_off: l.scheme_off, net: l.net })) };
};

export function createSale(ctx, b) {
  const { db, user } = ctx, cfg = shop(db);
  return db.tx(() => {
    const on = date(b.date, 'Bill date', day());
    if (on > day()) fail('Bill date cannot be in the future');
    if (on < day() && !can(user, 'credit')) fail('Only a manager can enter a bill for an earlier date');
    if (b.reservation_id) {
      const r = release(ctx, Number(b.reservation_id), 'sold');
      if (r.customer_id !== b.customer_id || !b.items.some((i) => i.product_id === r.product_id)) fail('This bill does not match the reservation');
    }
    const q = quote(ctx, b);
    if (q.over_limit) fail(q.over_limit, 403);
    const pays = (b.payments ?? []).map((p) => ({ mode: MODES.includes(p.mode) ? p.mode : fail('Payment mode is not valid'), amount: int(p.amount, 'Payment'), reference: str(p.reference, 'Reference') })).filter((p) => p.amount);
    const exchange = int(b.exchange?.value, 'Exchange value'), exchangeNote = str(b.exchange?.note, 'Exchange item', { required: exchange > 0 });
    if (exchange) pays.push({ mode: 'exchange', amount: exchange, reference: exchangeNote });
    const credit = q.total - pays.reduce((a, p) => a + p.amount, 0);
    if (credit < 0) fail('Payment is more than the bill total');
    if (credit && !q.customer) fail('Choose a customer to sell on udhaar');
    if (credit && !q.customer.phone) fail('Add a mobile number for this customer before giving udhaar');
    if (credit) {
      const after = customerBalance(db, q.customer.id) + credit;
      if (after > q.customer.credit_limit && !(b.approve_credit && can(user, 'credit'))) {
        fail(can(user, 'credit') ? 'CREDIT_LIMIT' : `This crosses the udhaar limit of ${q.customer.name}. Ask the manager to approve.`, 409);
      }
    }
    const seller = b.staff_id || sellerOn(db, user.id, on), staff_id = seller ? pickSeller(db, seller, on) : null;
    const id = db.insert('sales', {
      no: db.nextNo('INV', on), date: on, customer_id: q.customer?.id ?? null, gross: q.gross, discount: q.discount, taxable: q.taxable, cgst: q.cgst, sgst: q.sgst, igst: q.igst, round_off: q.round_off, total: q.total, cost: q.cost,
      due_date: credit ? date(b.due_date, 'Due date', addDays(on, cfg.credit_days)) : null, note: str(b.note, 'Note'), exchange_note: exchangeNote, user_id: user.id, staff_id, created_at: now(),
    });
    for (const l of q.lines) {
      const serials = serialList(l.p, l.serials, l.qty), warranty = l.p.warranty_months ? addMonths(on, l.p.warranty_months) : null;
      move(ctx, l.p, { qty: l.qty, src: 'available', type: 'sale', ref: id, serials, link: { sale_id: id, warranty_until: warranty } });
      db.insert('sale_items', { sale_id: id, product_id: l.p.id, name: [l.p.brand, l.p.name, l.p.model, l.p.variant].filter((x, i) => x && (i === 1 || !l.p.name.toLowerCase().includes(x.toLowerCase()))).join(' '), hsn: l.p.hsn, qty: l.qty, unit: l.p.unit, pack: l.pack ? `${l.count} ${l.pack}` : '', price: l.price, gross: l.gross,
        discount: l.discount, gst_rate: l.p.gst_rate, taxable: l.taxable, tax: l.tax, net: l.net, cost: l.p.cost, serials: JSON.stringify(serials), warranty_until: warranty, scheme: l.scheme });
    }
    for (const p of pays) addMoney(ctx, { ...p, date: on, dir: 'in', kind: 'customer', party_id: q.customer?.id ?? null, ref_type: 'sale', ref_id: id });
    return { id, credit };
  });
}

export function saleDetail({ db, user }, id) {
  const s = get(db, 'sales', id, 'Bill');
  const items = db.all('SELECT i.*, p.track_serial FROM sale_items i JOIN products p ON p.id=i.product_id WHERE sale_id=? ORDER BY i.id', id).map((i) => ({ ...i, serials: JSON.parse(i.serials) }));
  const payments = db.all("SELECT mode,amount,reference,date,no FROM money WHERE ref_type='sale' AND ref_id=? AND void IS NULL", id);
  const returns = db.all("SELECT * FROM returns WHERE kind='sale' AND ref_id=?", id);
  for (const r of returns) for (const x of db.all('SELECT * FROM return_items WHERE return_id=?', r.id)) {
    const back = JSON.parse(x.serials), it = items.find((i) => i.id === x.item_id);
    (r.items ??= []).push({ name: it.name, hsn: it.hsn, unit: it.unit, qty: x.qty, gst_rate: x.gst_rate, taxable: x.taxable, tax: x.tax, serials: back });
    it.back = [...(it.back ?? []), ...back];
  }
  const strip = ({ cost, ...r }) => can(user, 'cost') ? { cost, ...r } : r;
  return { sale: strip(s), items: items.map(strip), payments, returns: returns.map(strip), customer: s.customer_id ? get(db, 'customers', s.customer_id) : null, paid: payments.reduce((a, p) => a + p.amount, 0),
    balance: s.customer_id ? customerBalance(db, s.customer_id) : 0, user: db.val('SELECT name FROM users WHERE id=?', s.user_id), seller: db.val('SELECT name FROM staff WHERE id=?', s.staff_id), shop: shop(db) };
}

// Works for both directions: a customer bringing goods back, and goods going back to a supplier
function proportion(total, qty, before, now) { return Math.round((total * (before + now)) / qty) - Math.round((total * before) / qty); }
export function returnSale(ctx, b) {
  const { db } = ctx;
  return db.tx(() => {
    const s = get(db, 'sales', b.sale_id, 'Bill'), on = day(), rows = [];
    for (const it of b.items ?? []) {
      if (!Number(it.qty)) continue;
      const i = db.get('SELECT * FROM sale_items WHERE id=? AND sale_id=?', it.item_id, s.id) ?? fail('Item is not on this bill');
      const p = product(db, i.product_id), qty = quantity(p, it.qty);
      if (qty > round3(i.qty - i.returned)) fail(`${i.name}: only ${round3(i.qty - i.returned)} left to return`);
      const serials = serialList(p, it.serials, qty), sold = JSON.parse(i.serials).map((x) => x.toLowerCase());
      if (serials.some((x) => !sold.includes(x.toLowerCase()))) fail(`${i.name}: that serial number was not on this bill`);
      const net = proportion(i.net, i.qty, i.returned, qty), taxable = proportion(i.taxable, i.qty, i.returned, qty);
      rows.push({ i, p, qty, serials, net, taxable, tax: net - taxable, to: it.damaged ? 'damaged' : 'returned' });
      db.update('sale_items', i.id, { returned: round3(i.returned + qty) });
    }
    if (!rows.length) fail('Choose what is being returned');
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0), tax = sum('tax'), full = !db.get('SELECT 1 FROM sale_items WHERE sale_id=? AND returned<qty', s.id);
    const earlier = db.val("SELECT ifnull(sum(total),0) FROM returns WHERE kind='sale' AND ref_id=?", s.id);
    const total = full ? s.total - earlier : Math.min(Math.round(sum('net') / 100) * 100, s.total - earlier);
    const cgst = s.igst ? 0 : Math.round(tax / 2);
    const id = db.insert('returns', { no: db.nextNo('CRN', on), kind: 'sale', ref_id: s.id, party_id: s.customer_id, date: on, taxable: sum('taxable'), cgst, sgst: s.igst ? 0 : tax - cgst, igst: s.igst ? tax : 0, total,
      cost: Math.round(rows.reduce((a, r) => a + r.i.cost * r.qty, 0)), reason: str(b.reason, 'Reason', { required: true }), user_id: ctx.user.id, created_at: now() });
    for (const r of rows) {
      r.p = product(db, r.p.id); // the same product can be on two lines
      const held = r.p.available + r.p.reserved + r.p.damaged + r.p.returned; // comes back at the cost it left at
      move(ctx, { ...r.p, cost: r.i.cost }, { qty: r.qty, dst: r.to, type: 'sale return', ref: id, serials: r.serials, from: 'sold', link: { warranty_until: null } });
      db.update('products', r.p.id, { cost: Math.round(((held * r.p.cost + r.qty * r.i.cost) / (held + r.qty)) * 1e4) / 1e4 });
      db.insert('return_items', { return_id: id, item_id: r.i.id, product_id: r.p.id, qty: r.qty, gst_rate: r.i.gst_rate, taxable: r.taxable, tax: r.tax, serials: JSON.stringify(r.serials) });
    }
    // Money goes back only after the return has cleared what the customer still owes
    let refund = 0;
    if (b.refund_mode !== 'adjust' || !s.customer_id) {
      const mode = MODES.includes(b.refund_mode) ? b.refund_mode : fail('Choose how the money is refunded');
      refund = s.customer_id ? Math.min(total, Math.max(0, -customerBalance(db, s.customer_id))) : total;
      if (refund) addMoney(ctx, { dir: 'out', mode, amount: refund, kind: 'customer', party_id: s.customer_id, ref_type: 'return', ref_id: id });
    }
    return { id, total, refund };
  });
}

export function searchSold({ db }, q) {
  q = str(q, 'Search', { required: true });
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  return db.all(`SELECT i.id, i.name, i.qty, i.returned, i.warranty_until, i.serials, s.no, s.date, c.name customer, c.phone FROM sale_items i JOIN sales s ON s.id=i.sale_id LEFT JOIN customers c ON c.id=s.customer_id
    WHERE s.no=? OR c.phone=? OR i.serials LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' ORDER BY s.id DESC LIMIT 50`, q, q, like, like).map((r) => ({ ...r, serials: JSON.parse(r.serials) }));
}
export function addClaim({ db }, b) {
  const i = get(db, 'sale_items', b.sale_item_id, 'Sold item'), t = now();
  return db.tx(() => ({ id: db.insert('claims', { no: db.nextNo('CLM', day()), sale_item_id: i.id, serial: str(b.serial, 'Serial'), issue: str(b.issue, 'Problem', { required: true, max: 1000 }), in_warranty: i.warranty_until && i.warranty_until >= day() ? 1 : 0, created_at: t, updated_at: t }) }));
}
export const CLAIM_STEPS = ['open', 'sent to company', 'ready', 'closed', 'rejected'];
export function updateClaim({ db }, id, b) {
  get(db, 'claims', id, 'Claim');
  db.update('claims', id, { status: CLAIM_STEPS.includes(b.status) ? b.status : fail('Status is not valid'), note: str(b.note, 'Note', { max: 1000 }), updated_at: now() });
}
export function saveScheme({ db }, b, id) {
  const kind = b.kind === 'percent' ? 'percent' : 'flat';
  const row = { name: str(b.name, 'Name', { required: true }), kind, value: int(b.value, 'Value', { min: 1, max: kind === 'percent' ? 100 : 1e9 }), category_id: b.category_id ? Number(b.category_id) : null, product_id: b.product_id ? Number(b.product_id) : null,
    brand: str(b.brand, 'Brand'), min_qty: num(b.min_qty || 1, 'Minimum quantity'), starts: date(b.starts, 'Start date'), ends: date(b.ends, 'End date'), active: b.active === false ? 0 : 1 };
  if (row.ends < row.starts) fail('End date is before the start date');
  if (id) db.update('schemes', id, row); else id = db.insert('schemes', row);
  return { id };
}
export { proportion };
