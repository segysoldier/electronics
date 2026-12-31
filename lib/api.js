import { join } from 'node:path';
import { fail, str, int, num, date, day, now, phone, gstin, rupees, changes } from './util.js';
import { shop, SHOP_DEFAULTS } from './db.js';
import { ROLES, can, changePassword, saveUser } from './auth.js';
import * as stock from './stock.js';
import * as catalog from './catalog.js';
import * as sales from './sales.js';
import * as buy from './purchases.js';
import * as money from './money.js';
import * as staff from './staff.js';
import * as reports from './reports.js';
import { insights } from './insights.js';
import * as wa from './whatsapp.js';
import * as cctv from './cctv.js';

const id = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : fail('Not found', 404); };
const state = (v) => { const s = str(v, 'State', { max: 2 }); return !s || /^\d\d$/.test(s) ? s : fail('State is not valid'); };

function saveCustomer({ db, user }, b, cid) {
  const row = { name: str(b.name, 'Name', { required: true }), phone: phone(b.phone), address: str(b.address, 'Address', { max: 500 }), gstin: gstin(b.gstin), state: state(b.state), offers_ok: b.offers_ok ? 1 : 0, note: str(b.note, 'Note', { max: 1000 }) };
  row.state ||= row.gstin.slice(0, 2);
  // Only people who may approve credit can set how much udhaar is allowed
  if (can(user, 'credit')) Object.assign(row, { credit_limit: int(b.credit_limit, 'Udhaar limit'), opening: int(b.opening, 'Old balance', { min: -1e13 }) });
  const twin = row.phone && db.get('SELECT name FROM customers WHERE phone=? AND id<>?', row.phone, cid ?? 0);
  if (twin) fail(`${twin.name} already has this mobile number`);
  const old = cid ? db.get('SELECT credit_limit, opening FROM customers WHERE id=?', cid) ?? fail('Customer not found', 404) : null;
  if (old) db.update('customers', cid, row); else cid = db.insert('customers', { ...row, created_at: now() });
  return { id: cid, note: changes(old, row, { credit_limit: ['udhaar limit', rupees], opening: ['old balance', rupees] }) };
}
function saveSupplier({ db }, b, sid) {
  const row = { name: str(b.name, 'Name', { required: true }), contact: str(b.contact, 'Contact person'), phone: str(b.phone, 'Phone', { max: 30 }), gstin: gstin(b.gstin), state: state(b.state), address: str(b.address, 'Address', { max: 500 }), opening: int(b.opening, 'Old balance', { min: -1e13 }), credit_days: int(b.credit_days, 'Credit days', { max: 365 }) };
  row.state ||= row.gstin.slice(0, 2);
  if (sid) { db.get('SELECT 1 FROM suppliers WHERE id=?', sid) ?? fail('Supplier not found', 404); db.update('suppliers', sid, row); } else sid = db.insert('suppliers', { ...row, created_at: now() });
  return { id: sid };
}
function saveShop({ db }, b) {
  const row = { ...shop(db) };
  for (const [k, d] of Object.entries(SHOP_DEFAULTS)) if (k in b) row[k] = typeof d === 'number' ? num(b[k], k, { max: 1e13 }) : str(b[k], k, { max: 1000 });
  row.gstin = gstin(row.gstin); row.state = state(row.state) || row.gstin.slice(0, 2); row.name = str(row.name, 'Shop name', { required: true });
  row.opening_cash = int(row.opening_cash, 'Opening cash');
  row.locked_to = date(row.locked_to, 'Books closed up to', '');
  if (row.locked_to >= day()) fail('Books can only be closed up to a day before today');
  if (row.reminder_hour > 23) fail('Reminder hour must be between 0 and 23');
  db.set('shop', row);
}

// [method, path, permission, handler]. The permission is checked before the handler runs.
export const ROUTES = [
  ['GET', '/me', null, ({ db, user }) => ({ user: { ...user, role_label: ROLES[user.role].label, perms: ROLES[user.role].perms }, shop: shop(db), roles: Object.entries(ROLES).map(([value, r]) => ({ value, label: r.label })), units: stock.UNITS, modes: money.MODES, expenses: money.EXPENSES, claim_steps: sales.CLAIM_STEPS, whatsapp: wa.KINDS.filter((k) => wa.apiReady(db, k)), today: day() })],
  ['PUT', '/me/password', null, (c) => { if (c.db.setting('demo')) fail('The sample shop keeps its password'); changePassword(c.db, c.user, c.body); }],
  ['GET', '/dashboard', null, (c) => reports.dashboard(c)],

  ['GET', '/categories', null, ({ db }) => db.all('SELECT c.*, (SELECT count(*) FROM products WHERE category_id=c.id AND active=1) products FROM categories c ORDER BY grp, name')],
  ['POST', '/categories', 'products', (c) => catalog.saveCategory(c, c.body)],
  ['PUT', '/categories/:id', 'products', (c) => catalog.saveCategory(c, c.body, id(c.p.id))],
  ['GET', '/products', null, (c) => catalog.listProducts(c, c.q)],
  ['GET', '/products/:id', null, (c) => catalog.productDetail(c, id(c.p.id))],
  ['GET', '/scan', null, (c) => catalog.scan(c, c.q.code)],
  ['POST', '/products', 'products', (c) => catalog.saveProduct(c, c.body)],
  ['PUT', '/products/:id', 'products', (c) => catalog.saveProduct(c, c.body, id(c.p.id))],
  ['POST', '/products/import', 'products', (c) => catalog.importProducts(c, c.body.rows)],

  ['POST', '/stock/adjust', 'stock', (c) => stock.adjust(c, c.body)],
  ['POST', '/stock/count', 'stock', (c) => stock.count(c, c.body)],
  ['GET', '/reservations', null, ({ db, user }) => db.all("SELECT r.*, c.name customer, c.phone, p.name product, p.unit FROM reservations r JOIN customers c ON c.id=r.customer_id JOIN products p ON p.id=r.product_id WHERE r.status='open' ORDER BY r.until, r.id").map(({ phone, ...r }) => ({ ...r, ...(can(user, 'customers') ? { phone } : {}), serials: JSON.parse(r.serials) }))],
  ['POST', '/reservations', 'sell', (c) => stock.reserve(c, c.body)],
  ['POST', '/reservations/:id/release', 'sell', (c) => { stock.release(c, id(c.p.id)); }],

  ['GET', '/suppliers', ['receive', 'purchases'], ({ db, user }) => can(user, 'purchases') ? money.suppliersWithBalance(db) : db.all('SELECT id,name FROM suppliers ORDER BY name')],
  ['POST', '/suppliers', 'purchases', (c) => saveSupplier(c, c.body)],
  ['PUT', '/suppliers/:id', 'purchases', (c) => saveSupplier(c, c.body, id(c.p.id))],
  ['GET', '/suppliers/:id/ledger', 'purchases', (c) => money.ledger(c.db, 'supplier', id(c.p.id))],
  ['GET', '/purchases', ['receive', 'purchases'], ({ db, user }) => { const rows = db.all('SELECT p.*, s.name supplier, (SELECT count(*) FROM purchase_items WHERE purchase_id=p.id) items FROM purchases p JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC LIMIT 5000'); return can(user, 'cost') ? rows : rows.map(({ total, taxable, cgst, sgst, igst, ...r }) => r); }],
  ['GET', '/purchases/:id', ['receive', 'purchases'], (c) => { const d = buy.purchaseDetail(c, id(c.p.id)); if (can(c.user, 'cost')) return d; const { id: pid, no, date: on, status, supplier_invoice } = d.purchase; return { purchase: { id: pid, no, date: on, status, supplier_invoice }, supplier: { name: d.supplier.name }, returns: [], items: d.items.map(({ cost, taxable, tax, ...r }) => r) }; }],
  ['POST', '/purchases', 'purchases', (c) => buy.createPurchase(c, c.body)],
  ['POST', '/purchases/:id/receive', 'receive', (c) => { if (c.body.paid?.amount && !can(c.user, 'pay')) fail('You cannot record payments', 403); const r = buy.receivePurchase(c, id(c.p.id), c.body); if (!can(c.user, 'cost')) delete r.total; return r; }],
  ['POST', '/purchases/:id/cancel', 'purchases', (c) => { buy.cancelPurchase(c, id(c.p.id)); }],
  ['POST', '/purchases/:id/return', 'purchases', (c) => buy.returnPurchase(c, id(c.p.id), c.body)],
  ['POST', '/supplier-payments', 'pay', (c) => money.supplierPayment(c, c.body)],

  ['GET', '/customers', 'customers', ({ db }) => money.customersWithBalance(db)],
  ['POST', '/customers', 'customers', (c) => saveCustomer(c, c.body)],
  ['PUT', '/customers/:id', 'customers', (c) => saveCustomer(c, c.body, id(c.p.id))],
  ['GET', '/customers/:id/ledger', 'customers', (c) => ({ ...money.ledger(c.db, 'customer', id(c.p.id)), items: c.db.all('SELECT i.name, i.qty, i.unit, i.net, i.warranty_until, i.returned, s.no, s.date, s.id sale_id FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.customer_id=? ORDER BY s.id DESC LIMIT 200', id(c.p.id)) })],
  ['GET', '/udhaar', 'collect', ({ db }) => money.receivables(db)],
  ['POST', '/customer-payments', 'collect', (c) => money.customerPayment(c, c.body)],
  ['POST', '/promises', 'collect', (c) => money.addPromise(c, c.body)],

  ['POST', '/sales/quote', 'sell', (c) => sales.publicQuote(c, c.body)],
  ['POST', '/sales', 'sell', (c) => sales.createSale(c, c.body)],
  ['GET', '/sales', null, ({ db, user, q }) => {
    if (!can(user, 'sell') && !can(user, 'finance')) fail('You do not have access to this', 403);
    const [from, to] = reports.range(q);
    return db.all(`SELECT s.id,s.no,s.date,s.created_at,s.total,s.discount,ifnull(c.name,'Walk-in customer') customer,c.phone,u.name user,(SELECT count(*) FROM sale_items WHERE sale_id=s.id) items,
      ifnull((SELECT sum(total) FROM returns WHERE kind='sale' AND ref_id=s.id),0) returned,
      ifnull((SELECT sum(amount) FROM money WHERE ref_type='sale' AND ref_id=s.id AND void IS NULL),0) paid FROM sales s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.user_id WHERE s.date BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 5000`, from, to);
  }],
  ['GET', '/sales/:id', null, (c) => can(c.user, 'sell') || can(c.user, 'finance') ? sales.saleDetail(c, id(c.p.id)) : fail('You do not have access to this', 403)],
  ['POST', '/sales/return', 'returns', (c) => sales.returnSale(c, c.body)],
  ['GET', '/schemes', null, ({ db }) => db.all('SELECT s.*, c.name category, p.name product FROM schemes s LEFT JOIN categories c ON c.id=s.category_id LEFT JOIN products p ON p.id=s.product_id ORDER BY s.active DESC, s.ends DESC')],
  ['POST', '/schemes', 'marketing', (c) => sales.saveScheme(c, c.body)],
  ['PUT', '/schemes/:id', 'marketing', (c) => sales.saveScheme(c, c.body, id(c.p.id))],
  ['GET', '/warranty/search', 'claims', (c) => sales.searchSold(c, c.q.q)],
  ['GET', '/claims', 'claims', ({ db }) => db.all("SELECT k.*, i.name product, s.no bill, s.date sold, c.name customer, c.phone FROM claims k JOIN sale_items i ON i.id=k.sale_item_id JOIN sales s ON s.id=i.sale_id LEFT JOIN customers c ON c.id=s.customer_id ORDER BY k.status IN ('closed','rejected'), k.id DESC LIMIT 500")],
  ['POST', '/claims', 'claims', (c) => sales.addClaim(c, c.body)],
  ['PUT', '/claims/:id', 'claims', (c) => sales.updateClaim(c, id(c.p.id), c.body)],

  ['GET', '/cashbook', 'finance', ({ db, user, q }) => { const d = money.cashbook(db, ...reports.range(q)); return can(user, 'salary') ? d : { ...d, entries: d.entries.map((e) => e.kind === 'staff' ? { ...e, party: 'Staff payment', party_id: null, note: '' } : e) }; }],
  ['POST', '/cashbook/close', 'finance', (c) => money.closeDay(c, c.body)],
  ['POST', '/expenses', 'expenses', (c) => money.expense(c, c.body)],
  ['POST', '/owner-money', 'finance', (c) => money.ownerMoney(c, c.body)],
  ['POST', '/money/:id/void', 'finance', (c) => { money.voidMoney(c, id(c.p.id), c.body.reason); }],
  ['GET', '/reports/pnl', 'finance', ({ db, q }) => reports.pnl(db, ...reports.range(q))],
  ['GET', '/reports/gst', 'finance', ({ db, q }) => reports.gst(db, ...reports.range(q))],
  ['GET', '/reports/sales', 'finance', ({ db, q }) => reports.salesBy(db, q.by, ...reports.range(q))],
  ['GET', '/reports/monthly', 'finance', ({ db }) => reports.monthly(db)],
  ['GET', '/sellers', 'sell', ({ db }) => staff.sellers(db)],
  ['PUT', '/sales/:id/seller', 'attendance', (c) => staff.changeSeller(c, id(c.p.id), c.body.staff_id)],
  ['GET', '/attendance', 'attendance', ({ db, q }) => staff.attendance(db, q)],
  ['POST', '/attendance', 'attendance', (c) => staff.mark(c, c.body)],
  ['GET', '/staff', 'salary', ({ db }) => staff.listStaff(db)],
  ['POST', '/staff', 'users', (c) => staff.saveStaff(c, c.body)],
  ['PUT', '/staff/:id', 'users', (c) => staff.saveStaff(c, c.body, id(c.p.id))],
  ['GET', '/staff/:id/ledger', 'salary', ({ db, p }) => staff.staffLedger(db, id(p.id))],
  ['POST', '/staff-payments', 'salary', (c) => staff.payStaff(c, c.body)],
  ['GET', '/salary', 'salary', ({ db, q }) => staff.salaries(db, q)],
  ['POST', '/salary', 'salary', (c) => staff.makeSalary(c, c.body)],
  ['POST', '/salary/all', 'salary', (c) => staff.makeAll(c, c.body)],
  ['GET', '/salary/:id', 'salary', ({ db, p }) => ({ ...staff.payslip(db, id(p.id)), shop: shop(db) })],
  ['POST', '/salary/:id/void', 'salary', (c) => staff.voidSalary(c, id(c.p.id), c.body.reason)],

  ['GET', '/insights', 'insights', ({ db }) => insights(db)],

  ['GET', '/messages', 'marketing', ({ db }) => wa.listMessages(db)],
  ['POST', '/messages', null, async (c) => {
    const need = { invoice: 'sell', payment: 'collect', reminder: 'collect', warranty: 'claims', offer: 'marketing' }[c.body.kind];
    if (!need || !can(c.user, need)) fail('You do not have access to this', 403);
    return wa.send(c.db, wa.compose(c.db, c.body));
  }],
  ['POST', '/messages/:id/send', 'marketing', (c) => wa.send(c.db, id(c.p.id))],
  ['DELETE', '/messages/:id', 'marketing', (c) => { c.db.run("DELETE FROM messages WHERE id=? AND status IN ('ready','failed')", id(c.p.id)); }],
  ['GET', '/audience', 'marketing', ({ db, q }) => wa.audience(db, q)],
  ['POST', '/campaign', 'marketing', (c) => { const { ids } = wa.campaign(c, c.body), sending = wa.apiReady(c.db, 'offer'); if (sending) wa.sendMany(c.db, ids); return { count: ids.length, sending }; }],
  ['POST', '/reminders', 'marketing', (c) => { const ids = wa.queueReminders(c.db), sending = wa.apiReady(c.db, 'reminder'); if (sending) wa.sendMany(c.db, ids); return { count: ids.length, sending }; }],

  ['GET', '/cameras', 'cctv', ({ db, user }) => db.all('SELECT id,name,area,active,snapshot_url,key FROM cameras ORDER BY name').map(({ key, snapshot_url, ...c }) => ({ ...c, has_picture: Boolean(snapshot_url), ...(user.role === 'owner' ? { key } : {}) }))],
  ['POST', '/cameras', 'settings', (c) => cctv.saveCamera(c, c.body)],
  ['PUT', '/cameras/:id', 'settings', (c) => cctv.saveCamera(c, c.body, id(c.p.id))],
  ['GET', '/cameras/:id/snapshot', 'cctv', async (c) => ({ $image: await cctv.snapshot(c.db, id(c.p.id)) })],
  ['GET', '/cctv', 'cctv', ({ db, q }) => cctv.listEvents(db, q)],
  ['POST', '/cctv', 'cctv', (c) => cctv.addEvent(c, c.body, join(c.dir, 'cctv'))],
  ['POST', '/cctv/:id/review', 'cctv', (c) => { cctv.review(c, id(c.p.id), c.body); }],

  ['GET', '/settings', 'settings', ({ db }) => ({ shop: shop(db), whatsapp: wa.waStatus(db) })],
  ['PUT', '/settings/shop', 'settings', (c) => { saveShop(c, c.body); }],
  ['PUT', '/settings/whatsapp', 'settings', (c) => { wa.saveWa(c, c.body); }],
  ['GET', '/users', 'users', ({ db }) => db.all('SELECT id,name,username,role,active FROM users ORDER BY name')],
  ['POST', '/users', 'users', (c) => ({ id: saveUser(c.db, c.body) })],
  ['PUT', '/users/:id', 'users', (c) => ({ id: saveUser(c.db, c.body, id(c.p.id)) })],
  ['GET', '/audit', 'users', ({ db }) => db.all('SELECT a.*, u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 500')],
].map(([method, path, perm, fn]) => ({ method, perm, fn, path, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>\\d+)') + '$') }));
