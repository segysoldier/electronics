import { DatabaseSync } from 'node:sqlite';
import { fail, finYear } from './util.js';

// Append new steps; never edit an old one, because shops already ran it.
const MIGRATIONS = [`
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE counters (series TEXT, fy TEXT, n INTEGER NOT NULL, PRIMARY KEY (series, fy));
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, action TEXT NOT NULL);

CREATE TABLE categories (id INTEGER PRIMARY KEY, grp TEXT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  gst_rate REAL NOT NULL DEFAULT 18, hsn TEXT NOT NULL DEFAULT '', season TEXT NOT NULL DEFAULT 'all');
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category_id INTEGER NOT NULL REFERENCES categories(id),
  brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', variant TEXT NOT NULL DEFAULT '', dimensions TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL UNIQUE COLLATE NOCASE, barcode TEXT UNIQUE, hsn TEXT NOT NULL DEFAULT '', gst_rate REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'pcs', pack_name TEXT NOT NULL DEFAULT '', pack_size REAL NOT NULL DEFAULT 0, pack_price INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0, price INTEGER NOT NULL DEFAULT 0, mrp INTEGER NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0, track_serial INTEGER NOT NULL DEFAULT 0, warranty_months INTEGER NOT NULL DEFAULT 0,
  specs TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', supplier_id INTEGER REFERENCES suppliers(id),
  available REAL NOT NULL DEFAULT 0 CHECK (available >= 0), reserved REAL NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  damaged REAL NOT NULL DEFAULT 0 CHECK (damaged >= 0), returned REAL NOT NULL DEFAULT 0 CHECK (returned >= 0),
  counted_at TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE serials (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), serial TEXT NOT NULL COLLATE NOCASE,
  status TEXT NOT NULL, purchase_id INTEGER, sale_id INTEGER, warranty_until TEXT, UNIQUE (product_id, serial));
CREATE INDEX serials_serial ON serials(serial);
CREATE TABLE stock_moves (id INTEGER PRIMARY KEY, at TEXT NOT NULL, product_id INTEGER NOT NULL REFERENCES products(id), qty REAL NOT NULL,
  src TEXT, dst TEXT, type TEXT NOT NULL, ref_id INTEGER, cost REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', user_id INTEGER);
CREATE INDEX moves_product ON stock_moves(product_id);

CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', opening INTEGER NOT NULL DEFAULT 0,
  credit_days INTEGER NOT NULL DEFAULT 30, created_at TEXT NOT NULL);
CREATE TABLE purchases (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  supplier_invoice TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, received_at TEXT, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  taxable INTEGER NOT NULL DEFAULT 0, cgst INTEGER NOT NULL DEFAULT 0, sgst INTEGER NOT NULL DEFAULT 0, igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0, user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE purchase_items (id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), product_id INTEGER NOT NULL REFERENCES products(id),
  ordered REAL NOT NULL, received REAL NOT NULL DEFAULT 0, returned REAL NOT NULL DEFAULT 0, cost REAL NOT NULL, gst_rate REAL NOT NULL,
  taxable INTEGER NOT NULL DEFAULT 0, tax INTEGER NOT NULL DEFAULT 0);
CREATE INDEX pitems ON purchase_items(purchase_id);

CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', opening INTEGER NOT NULL DEFAULT 0, credit_limit INTEGER NOT NULL DEFAULT 0,
  offers_ok INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE UNIQUE INDEX customers_phone ON customers(phone) WHERE phone <> '';
CREATE TABLE sales (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, date TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id),
  gross INTEGER NOT NULL, discount INTEGER NOT NULL, taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL, igst INTEGER NOT NULL,
  round_off INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL, due_date TEXT, note TEXT NOT NULL DEFAULT '',
  exchange_note TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL);
CREATE INDEX sales_date ON sales(date);
CREATE INDEX sales_customer ON sales(customer_id);
CREATE TABLE sale_items (id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL, hsn TEXT NOT NULL, qty REAL NOT NULL, unit TEXT NOT NULL, pack TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL,
  gross INTEGER NOT NULL, discount INTEGER NOT NULL, gst_rate REAL NOT NULL, taxable INTEGER NOT NULL, tax INTEGER NOT NULL, net INTEGER NOT NULL,
  cost REAL NOT NULL, returned REAL NOT NULL DEFAULT 0, serials TEXT NOT NULL DEFAULT '[]', warranty_until TEXT, scheme TEXT NOT NULL DEFAULT '');
CREATE INDEX sitems ON sale_items(sale_id);
CREATE INDEX sitems_product ON sale_items(product_id);
-- Customer credit notes and supplier debit notes
CREATE TABLE returns (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, party_id INTEGER, date TEXT NOT NULL,
  taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL, igst INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE return_items (id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES returns(id), item_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
  qty REAL NOT NULL, gst_rate REAL NOT NULL, taxable INTEGER NOT NULL, tax INTEGER NOT NULL, serials TEXT NOT NULL DEFAULT '[]');
CREATE TABLE reservations (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), product_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL, serials TEXT NOT NULL DEFAULT '[]', until TEXT, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL);
CREATE TABLE schemes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, value INTEGER NOT NULL, category_id INTEGER, product_id INTEGER,
  brand TEXT NOT NULL DEFAULT '', min_qty REAL NOT NULL DEFAULT 1, starts TEXT NOT NULL, ends TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);

-- Every rupee in or out: customer and supplier payments, expenses, owner cash, bank deposits
CREATE TABLE money (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, date TEXT NOT NULL, dir TEXT NOT NULL, mode TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0),
  kind TEXT NOT NULL, party_id INTEGER, category TEXT NOT NULL DEFAULT '', ref_type TEXT, ref_id INTEGER, reference TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', void TEXT, user_id INTEGER, created_at TEXT NOT NULL);
CREATE INDEX money_date ON money(date);
CREATE INDEX money_party ON money(kind, party_id);
CREATE TABLE day_close (date TEXT PRIMARY KEY, expected INTEGER NOT NULL, counted INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER, at TEXT NOT NULL);
CREATE TABLE promises (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), amount INTEGER NOT NULL, date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', after_money_id INTEGER NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE claims (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), serial TEXT NOT NULL DEFAULT '',
  issue TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', note TEXT NOT NULL DEFAULT '', in_warranty INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE messages (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), kind TEXT NOT NULL, text TEXT NOT NULL, params TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sent_at TEXT);
CREATE TABLE cameras (id INTEGER PRIMARY KEY, name TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', snapshot_url TEXT NOT NULL DEFAULT '', key TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE cctv_events (id INTEGER PRIMARY KEY, camera_id INTEGER NOT NULL REFERENCES cameras(id), at TEXT NOT NULL, dir TEXT NOT NULL, product_id INTEGER, qty REAL NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'checking', match_type TEXT, match_id INTEGER, review TEXT NOT NULL DEFAULT '', reviewed_by INTEGER);
`, `
-- Replies to recent saves, so a save that is sent twice after a lost connection counts once
CREATE TABLE requests (key TEXT PRIMARY KEY, reply TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX returns_party ON returns(kind, party_id);
CREATE INDEX returns_ref ON returns(kind, ref_id);
CREATE INDEX money_ref ON money(ref_type, ref_id);
CREATE INDEX purchases_supplier ON purchases(supplier_id);
CREATE INDEX messages_customer ON messages(customer_id, kind);
CREATE INDEX cctv_match ON cctv_events(match_type, match_id);
CREATE INDEX moves_type ON stock_moves(type, at);
`, `
-- The id WhatsApp gives a message, so its delivery reports can be matched
ALTER TABLE messages ADD COLUMN wa_id TEXT NOT NULL DEFAULT '';
CREATE INDEX messages_wa ON messages(wa_id) WHERE wa_id <> '';
`, `
-- People who work in the shop. user_id is their sign-in, if they have one
CREATE TABLE staff (id INTEGER PRIMARY KEY, name TEXT NOT NULL, job TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', joined TEXT NOT NULL, left_on TEXT, user_id INTEGER UNIQUE REFERENCES users(id),
  salary INTEGER NOT NULL DEFAULT 0, commission_pct REAL NOT NULL DEFAULT 0, opening INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE attendance (staff_id INTEGER NOT NULL REFERENCES staff(id), date TEXT NOT NULL, status TEXT NOT NULL, user_id INTEGER, PRIMARY KEY (staff_id, date));
CREATE INDEX attendance_date ON attendance(date);
-- One month's pay as it was worked out that day, so later changes of salary do not alter it
CREATE TABLE payslips (id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, staff_id INTEGER NOT NULL REFERENCES staff(id), month TEXT NOT NULL, date TEXT NOT NULL, days INTEGER NOT NULL, paid_days REAL NOT NULL,
  salary INTEGER NOT NULL, basic INTEGER NOT NULL, sales INTEGER NOT NULL, commission_pct REAL NOT NULL, commission INTEGER NOT NULL, bonus INTEGER NOT NULL, deduction INTEGER NOT NULL, total INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '', void TEXT, user_id INTEGER, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX payslips_month ON payslips(staff_id, month) WHERE void IS NULL;
CREATE INDEX payslips_date ON payslips(date);
ALTER TABLE sales ADD COLUMN staff_id INTEGER REFERENCES staff(id);
`];

const CATEGORIES = [
  // group, name, GST %, HSN, season
  ['Cooling', 'Air coolers', 18, '8479', 'summer'], ['Cooling', 'Ceiling & table fans', 18, '8414', 'summer'], ['Cooling', 'Exhaust fans', 18, '8414', 'summer'], ['Cooling', 'Air conditioners', 18, '8415', 'summer'],
  ['Home appliances', 'Refrigerators', 18, '8418', 'summer'], ['Home appliances', 'Washing machines', 18, '8450', 'festive'], ['Home appliances', 'Televisions', 18, '8528', 'festive'],
  ['Home appliances', 'Water heaters', 18, '8516', 'winter'], ['Home appliances', 'Room heaters', 18, '8516', 'winter'], ['Home appliances', 'Kitchen appliances', 18, '8509', 'festive'], ['Home appliances', 'Irons', 18, '8516', 'all'],
  ['Power equipment', 'Generators', 18, '8502', 'summer'], ['Power equipment', 'Inverters & UPS', 18, '8504', 'summer'], ['Power equipment', 'Batteries', 18, '8507', 'summer'], ['Power equipment', 'Stabilizers', 18, '9032', 'summer'], ['Power equipment', 'Solar equipment', 5, '8541', 'all'],
  ['Electrical wiring', 'Wires & cables', 18, '8544', 'all'], ['Electrical wiring', 'Switches & sockets', 18, '8536', 'all'], ['Electrical wiring', 'MCBs & distribution boards', 18, '8536', 'all'], ['Electrical wiring', 'Conduits & fittings', 18, '3917', 'all'],
  ['Lighting', 'LED bulbs & tubes', 18, '8539', 'all'], ['Lighting', 'Panels & downlights', 18, '9405', 'all'], ['Lighting', 'Decorative lights', 18, '9405', 'festive'], ['Lighting', 'Outdoor lighting', 18, '9405', 'all'],
  ['Electrical accessories', 'Plugs, holders & connectors', 18, '8536', 'all'], ['Electrical accessories', 'Extension boards & adapters', 18, '8536', 'all'], ['Electrical accessories', 'Regulators', 18, '8533', 'all'],
  ['Industrial & commercial', 'Motors', 18, '8501', 'all'], ['Industrial & commercial', 'Pumps', 18, '8413', 'summer'], ['Industrial & commercial', 'Electrical panels', 18, '8537', 'all'],
];

export function openDb(file) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  const cache = new Map();
  const st = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = raw.prepare(sql)); return s; };
  const db = {
    raw,
    all: (sql, ...p) => st(sql).all(...p),
    get: (sql, ...p) => st(sql).get(...p),
    val: (sql, ...p) => { const r = st(sql).get(...p); return r ? Object.values(r)[0] : undefined; },
    run: (sql, ...p) => st(sql).run(...p),
    insert(table, row) {
      const k = Object.keys(row);
      return Number(st(`INSERT INTO ${table} (${k}) VALUES (${k.map(() => '?')})`).run(...Object.values(row)).lastInsertRowid);
    },
    update(table, id, row) {
      st(`UPDATE ${table} SET ${Object.keys(row).map((c) => c + '=?')} WHERE id=?`).run(...Object.values(row), id);
    },
    tx(fn) {
      if (raw.isTransaction) return fn();
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    setting: (key, fallback = null) => { const v = db.val('SELECT value FROM settings WHERE key=?', key); return v === undefined ? fallback : JSON.parse(v); },
    set: (key, value) => db.run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)),
    // GST needs an unbroken series of at most 16 characters per financial year: INV/26-27/00001
    nextNo(series, onDate) {
      const fy = finYear(openDay(db, onDate));
      const n = db.val('INSERT INTO counters VALUES (?,?,1) ON CONFLICT DO UPDATE SET n=n+1 RETURNING n', series, fy);
      return `${series}/${fy}/${String(n).padStart(5, '0')}`;
    },
  };
  const version = raw.prepare('PRAGMA user_version').get().user_version;
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.tx(() => {
      raw.exec(MIGRATIONS[i]);
      if (i === 0) for (const [grp, name, gst_rate, hsn, season] of CATEGORIES) db.insert('categories', { grp, name, gst_rate, hsn, season });
      raw.exec(`PRAGMA user_version=${i + 1}`);
    });
  }
  return db;
}

export const SHOP_DEFAULTS = {
  name: '', address: '', phone: '', gstin: '', state: '', upi: '', terms: 'Goods once sold are covered by the manufacturer warranty only.',
  opening_cash: 0, max_discount_pct: 10, low_margin_pct: 8, credit_days: 15, lead_days: 7, cover_days: 30,
  reminder_gap_days: 7, reminder_hour: 10, cctv_window_min: 20, locked_to: '',
  tpl_invoice: 'Namaste {name}, thank you for shopping at {shop}. Bill {invoice}: {amount}. Paid {paid}, balance {balance}.',
  tpl_payment: 'Namaste {name}, {shop} has received {amount}. Your remaining balance is {balance}. Thank you.',
  tpl_reminder: 'Namaste {name}, a gentle reminder from {shop}: {amount} is pending on your account. Please pay at your convenience.',
  tpl_offer: 'Namaste {name}, {offer} - {shop}. Reply STOP to opt out.',
  tpl_warranty: 'Namaste {name}, update on your {product} from {shop}: {status}.',
};
export const shop = (db) => ({ ...SHOP_DEFAULTS, ...db.setting('shop', {}) });
// After GST is filed the owner closes the books, and nothing dated on or before that day can change
export const openDay = (db, d) => d > shop(db).locked_to ? d : fail(`The books are closed up to ${shop(db).locked_to.split('-').reverse().join('-')}. The owner can open them in Settings.`);
