import { fail, str, int, num, oneOf, now, rupees, changes } from './util.js';
import { UNITS, product, receiveAt, quantity, serialList } from './stock.js';
import { can } from './auth.js';

const SEASONS = ['all', 'summer', 'winter', 'festive'];
export function saveCategory({ db }, b, id) {
  const row = { grp: str(b.grp, 'Group', { required: true }), name: str(b.name, 'Name', { required: true }), gst_rate: num(b.gst_rate, 'GST rate', { max: 100 }), hsn: str(b.hsn, 'HSN', { max: 8 }), season: oneOf(b.season || 'all', SEASONS, 'Season') };
  if (db.get('SELECT 1 FROM categories WHERE name=? AND id<>?', row.name, id ?? 0)) fail('That category already exists');
  if (id) db.update('categories', id, row); else id = db.insert('categories', row);
  return { id };
}

const LIST = `SELECT p.*, c.name category, c.grp, s.name supplier FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN suppliers s ON s.id=p.supplier_id`;
export const hideCost = (user, rows) => can(user, 'cost') ? rows : rows.map(({ cost, ...r }) => r);
export function listProducts({ db, user }, q) {
  const where = [q.all ? '1' : 'p.active=1'], args = [];
  for (const word of str(q.q, 'Search').split(/\s+/).filter(Boolean)) {
    where.push(`(p.name||' '||p.brand||' '||p.model||' '||p.variant||' '||p.sku||' '||ifnull(p.barcode,'')||' '||c.name LIKE ? ESCAPE '\\' OR p.id IN (SELECT product_id FROM serials WHERE serial=?))`);
    args.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`, word);
  }
  if (q.category) { where.push('p.category_id=?'); args.push(Number(q.category)); }
  if (q.low) where.push('p.available<=p.min_stock AND p.min_stock>0');
  return hideCost(user, db.all(`${LIST} WHERE ${where.join(' AND ')} ORDER BY p.name LIMIT ?`, ...args, Math.min(Number(q.limit) || 5000, 5000)));
}
// What a barcode scanner sends: barcode, SKU or serial number
export function scan({ db, user }, code) {
  code = str(code, 'Code', { required: true });
  const p = db.get(`${LIST} WHERE p.active=1 AND (p.barcode=? OR p.sku=?)`, code, code);
  if (p) return { product: hideCost(user, [p])[0] };
  const s = db.all("SELECT * FROM serials WHERE serial=? AND status='available'", code);
  if (s.length === 1) return { product: hideCost(user, [db.get(`${LIST} WHERE p.id=?`, s[0].product_id)])[0], serial: s[0].serial };
  return { product: null };
}
export function productDetail({ db, user }, id) {
  product(db, id);
  const strip = (rows) => hideCost(user, rows);
  return {
    product: strip([db.get(`${LIST} WHERE p.id=?`, id)])[0],
    serials: db.all("SELECT serial,status,warranty_until FROM serials WHERE product_id=? ORDER BY status='available' DESC, id DESC LIMIT 500", id),
    moves: strip(db.all('SELECT m.*, u.name user FROM stock_moves m LEFT JOIN users u ON u.id=m.user_id WHERE product_id=? ORDER BY m.id DESC LIMIT 100', id)),
  };
}

export function saveProduct(ctx, b, id) {
  const { db } = ctx, old = id ? product(db, id) : null;
  const cat = db.get('SELECT * FROM categories WHERE id=?', b.category_id ?? 0) ?? fail('Choose a category');
  const row = {
    name: str(b.name, 'Name', { required: true }), category_id: cat.id, brand: str(b.brand, 'Brand'), model: str(b.model, 'Model'), variant: str(b.variant, 'Variant'), dimensions: str(b.dimensions, 'Dimensions'),
    sku: str(b.sku, 'SKU', { max: 40 }), barcode: str(b.barcode, 'Barcode', { max: 60 }) || null, hsn: str(b.hsn, 'HSN', { max: 8 }) || cat.hsn,
    gst_rate: b.gst_rate === '' || b.gst_rate == null ? cat.gst_rate : num(b.gst_rate, 'GST rate', { max: 100 }), unit: oneOf(b.unit || 'pcs', UNITS, 'Unit'),
    pack_name: str(b.pack_name, 'Pack name', { max: 20 }), pack_size: num(b.pack_size, 'Pack size'), pack_price: int(b.pack_price, 'Pack price'),
    price: int(b.price, 'Selling price'), mrp: int(b.mrp, 'MRP'), min_stock: num(b.min_stock, 'Low stock level'), track_serial: b.track_serial ? 1 : 0,
    warranty_months: int(b.warranty_months, 'Warranty', { max: 240 }), specs: str(b.specs, 'Specifications', { max: 2000 }), location: str(b.location, 'Shelf'),
    supplier_id: b.supplier_id ? Number(b.supplier_id) : null, active: b.active === false ? 0 : 1,
  };
  if (Boolean(row.pack_name) !== row.pack_size > 0) fail('Fill both pack name and pack size, or leave both empty');
  if (row.mrp && row.price > row.mrp) fail('Selling price cannot be above MRP');
  if (row.track_serial && row.unit !== 'pcs') fail('Serial numbers only work for items counted in pcs');
  if (row.barcode && db.get('SELECT 1 FROM products WHERE barcode=? AND id<>?', row.barcode, id ?? 0)) fail('Another product already has this barcode');
  if (row.sku && db.get('SELECT 1 FROM products WHERE sku=? AND id<>?', row.sku, id ?? 0)) fail('Another product already has this SKU');
  if (old) {
    const held = old.available + old.reserved + old.damaged + old.returned;
    if (held && (old.track_serial !== row.track_serial || old.unit !== row.unit)) fail('Unit and serial tracking can only change when stock is zero');
    if (held && !row.active) fail('This product still has stock, so it cannot be removed');
    // The form shows whole paise; the average behind it is finer, so an untouched cost must not be written back
    if (can(ctx.user, 'cost') && b.cost !== undefined && b.cost !== Math.round(old.cost)) row.cost = num(b.cost, 'Purchase price', { max: 1e12 });
    db.update('products', id, { ...row, sku: row.sku || old.sku });
    return { id, note: changes(old, row, { price: ['price', rupees], cost: ['cost', rupees], mrp: ['MRP', rupees], gst_rate: ['GST %'], active: ['active'] }) };
  }
  return db.tx(() => {
    const cost = num(b.cost, 'Purchase price', { max: 1e12 });
    const newId = db.insert('products', { ...row, sku: row.sku || `~${Math.random()}`, cost, created_at: now() });
    if (!row.sku) db.update('products', newId, { sku: `P${String(newId).padStart(5, '0')}` });
    if (Number(b.opening)) {
      const p = product(db, newId), qty = quantity(p, b.opening, 'Opening stock');
      receiveAt(ctx, p, qty, cost, { type: 'opening', serials: serialList(p, b.serials, qty) });
    }
    return { id: newId };
  });
}

// Rows from a spreadsheet; the whole file is refused if any row is wrong, so nothing is half imported
export function importProducts(ctx, rows) {
  const { db } = ctx;
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000) fail('The file needs between 1 and 5000 rows');
  return db.tx(() => {
    rows.forEach((r, i) => {
      try {
        const cat = db.get('SELECT id FROM categories WHERE name=?', str(r.category, 'Category', { required: true })) ?? fail(`Category "${r.category}" does not exist`);
        saveProduct(ctx, { ...r, category_id: cat.id });
      } catch (e) { fail(`Row ${i + 2}: ${e.message}`); }
    });
    return { added: rows.length };
  });
}
