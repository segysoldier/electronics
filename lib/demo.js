// A made-up shop with a year of trade, for trying the app. Names, brands and numbers are invented.
import { day, addDays, addMonths, now } from './util.js';
import { saveUser } from './auth.js';
import { saveProduct } from './catalog.js';
import { quote, createSale, returnSale, addClaim, updateClaim, saveScheme } from './sales.js';
import { createPurchase } from './purchases.js';
import { customerPayment, supplierPayment, expense, ownerMoney, addPromise, customerBalance, suppliersWithBalance } from './money.js';
import { adjust, reserve } from './stock.js';
import { saveCamera } from './cctv.js';
import { queueReminders } from './whatsapp.js';
import { saveStaff, makeSalary, payStaff, mark } from './staff.js';

// category, brand, name, price with GST, cost before GST, sold per month, options
const PRODUCTS = [
  ['Air coolers', 'Himgiri', 'Desert cooler 75 L', 11990, 8300, 7, { warranty_months: 12, variant: 'White' }], ['Air coolers', 'Himgiri', 'Tower cooler 35 L', 7490, 5150, 5, { warranty_months: 12 }],
  ['Ceiling & table fans', 'Vayu', 'Ceiling fan 1200 mm', 1890, 1230, 40, { warranty_months: 24, variant: 'Brown' }], ['Ceiling & table fans', 'Vayu', 'BLDC ceiling fan 1200 mm', 3290, 2180, 18, { warranty_months: 36, variant: 'White' }], ['Ceiling & table fans', 'Vayu', 'Table fan 400 mm', 2150, 1420, 12, { warranty_months: 24 }],
  ['Exhaust fans', 'Vayu', 'Exhaust fan 200 mm', 1390, 890, 11, { warranty_months: 12 }], ['Air conditioners', 'Sheetal', 'Split AC 1.5 ton 5 star', 42990, 32100, 5, { track_serial: true, warranty_months: 12, model: 'SH-18I5' }], ['Air conditioners', 'Sheetal', 'Split AC 1 ton 3 star', 32990, 25200, 4, { track_serial: true, warranty_months: 12, model: 'SH-12I3' }],
  ['Refrigerators', 'Griha', 'Double door fridge 253 L', 26990, 20400, 4, { track_serial: true, warranty_months: 12, model: 'GR-253D' }], ['Refrigerators', 'Griha', 'Single door fridge 185 L', 16490, 12500, 5, { track_serial: true, warranty_months: 12, model: 'GR-185S' }],
  ['Washing machines', 'Griha', 'Top load washing machine 7 kg', 17990, 13500, 4, { track_serial: true, warranty_months: 24, model: 'GW-70T' }], ['Televisions', 'Drishti', 'Smart LED TV 43 inch', 25990, 20100, 5, { track_serial: true, warranty_months: 12, model: 'DT-43S' }], ['Televisions', 'Drishti', 'Smart LED TV 32 inch', 13990, 10900, 5, { track_serial: true, warranty_months: 12, model: 'DT-32S' }],
  ['Water heaters', 'Ushna', 'Storage geyser 15 L', 7290, 5050, 9, { warranty_months: 24 }], ['Water heaters', 'Ushna', 'Instant geyser 3 L', 3190, 2130, 9, { warranty_months: 24 }], ['Room heaters', 'Ushna', 'Quartz heater 800 W', 1290, 790, 12, { warranty_months: 12 }], ['Room heaters', 'Ushna', 'Oil filled radiator 11 fin', 9490, 6700, 3, { warranty_months: 24 }],
  ['Kitchen appliances', 'Griha', 'Mixer grinder 750 W', 3490, 2290, 10, { warranty_months: 24 }], ['Kitchen appliances', 'Griha', 'Electric kettle 1.5 L', 990, 610, 10, { warranty_months: 12 }], ['Irons', 'Griha', 'Steam iron 1250 W', 1490, 960, 9, { warranty_months: 24 }],
  ['Inverters & UPS', 'Shakti', 'Sine wave inverter 1100 VA', 7890, 5750, 6, { track_serial: true, warranty_months: 24, model: 'SK-1100' }], ['Batteries', 'Shakti', 'Tubular battery 150 Ah', 15490, 11600, 6, { track_serial: true, warranty_months: 48, model: 'SK-150T' }], ['Stabilizers', 'Shakti', 'AC stabilizer 4 kVA', 2690, 1790, 6, { warranty_months: 36 }],
  ['Generators', 'Shakti', 'Portable generator 2.8 kVA', 52990, 41200, 1, { track_serial: true, warranty_months: 12, model: 'SK-G28' }], ['Solar equipment', 'Shakti', 'Solar panel 335 W', 9990, 8350, 5, { warranty_months: 120 }],
  ['Wires & cables', 'Tarang', 'FR copper wire 1.5 sq mm', 23, 15.4, 1500, { unit: 'metre', pack_name: 'roll', pack_size: 90, pack_price: 1950, variant: 'Red' }], ['Wires & cables', 'Tarang', 'FR copper wire 2.5 sq mm', 36, 24.6, 1100, { unit: 'metre', pack_name: 'roll', pack_size: 90, pack_price: 3100, variant: 'Blue' }], ['Wires & cables', 'Tarang', 'Flat submersible cable 3 core', 78, 54, 260, { unit: 'metre', pack_name: 'roll', pack_size: 100, pack_price: 7500 }],
  ['Switches & sockets', 'Tarang', 'Modular switch 6 A', 45, 25, 260, { pack_name: 'box', pack_size: 20, pack_price: 840 }], ['Switches & sockets', 'Tarang', 'Modular socket 16 A', 145, 84, 90, { pack_name: 'box', pack_size: 10, pack_price: 1380 }], ['MCBs & distribution boards', 'Tarang', 'Single pole MCB 16 A', 215, 128, 60, { warranty_months: 12 }], ['MCBs & distribution boards', 'Tarang', 'Distribution board 8 way', 1690, 1080, 9, {}],
  ['Conduits & fittings', 'Tarang', 'PVC conduit 25 mm, 3 m', 95, 55, 150, {}], ['LED bulbs & tubes', 'Jyoti', 'LED bulb 9 W', 99, 54, 230, { warranty_months: 12, pack_name: 'box', pack_size: 10, pack_price: 920 }], ['LED bulbs & tubes', 'Jyoti', 'LED tube 20 W', 260, 152, 75, { warranty_months: 12 }],
  ['Panels & downlights', 'Jyoti', 'LED panel 15 W round', 420, 248, 60, { warranty_months: 24 }], ['Decorative lights', 'Jyoti', 'LED string light 10 m', 249, 118, 45, {}], ['Outdoor lighting', 'Jyoti', 'LED flood light 50 W', 1290, 805, 12, { warranty_months: 24 }],
  ['Plugs, holders & connectors', 'Tarang', 'Bulb holder', 35, 17, 90, {}], ['Extension boards & adapters', 'Tarang', 'Extension board 4 socket', 549, 325, 22, { warranty_months: 12 }], ['Regulators', 'Tarang', 'Fan regulator step type', 320, 246, 26, { warranty_months: 12 }],
  ['Motors', 'Shakti', 'Single phase motor 1 HP', 8490, 6400, 2, { warranty_months: 12 }], ['Pumps', 'Shakti', 'Monoblock pump 1 HP', 7990, 5950, 5, { warranty_months: 12 }], ['Decorative lights', 'Jyoti', 'Crystal chandelier 12 lamp', 18990, 13200, 0, {}], ['Room heaters', 'Ushna', 'Halogen heater 1200 W', 1990, 1880, 3, { warranty_months: 12 }],
];
const SUPPLIERS = [['Vayu Home Agencies', ['Vayu', 'Himgiri', 'Sheetal']], ['Griha Distributors', ['Griha', 'Drishti', 'Ushna']], ['Shakti Power Traders', ['Shakti']], ['Tarang Electricals Wholesale', ['Tarang', 'Jyoti']]];
const FIRST = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sana', 'Vikram', 'Anita', 'Imran', 'Pooja', 'Gurpreet', 'Neha', 'Suresh', 'Farah', 'Manoj', 'Kavita', 'Arjun', 'Ritu', 'Deepak', 'Lata'], LAST = ['Sharma', 'Khan', 'Verma', 'Singh', 'Gupta', 'Yadav', 'Mehta', 'Rao'];
const FIRMS = [['Bright Homes Contractors', 6e7], ['Navrang Interiors', 4e7], ['Om Electric Works', 3e7], ['Sunrise Builders', 8e7], ['City Care Hostel', 2e7], ['Annapurna Restaurant', 25e6]];
// name, work, monthly salary, commission %, sign-in (its place in the list of users)
const STAFF = [['Demo Manager', 'Store manager', 24000, .25, 1], ['Demo Sales', 'Counter sales', 15000, .5, 2], ['Demo Helper', 'Delivery and fitting', 12500, 0, null], ['Demo Warehouse', 'Godown', 11000, 0, 5]];
const SEASON = { summer: [.4, .7, 1.4, 2, 2.4, 2, 1.3, .9, .7, .5, .3, .3], winter: [2.4, 1.4, .4, .05, .05, .05, .05, .05, .2, .9, 2, 2.6], festive: [.8, .8, .8, .9, .9, .8, .8, 1, 1.3, 2.2, 1.7, 1], all: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1.15, 1.1, 1] };

export function seed(db) {
  let s = 20260401; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[int(0, a.length - 1)];
  const today = day(), start = addDays(today, -395), R = (n) => Math.round(n) * 100;
  db.tx(() => {
    db.set('demo', true);
    db.set('shop', { name: 'Sample Electricals', address: '12 Market Road, Sample Nagar, Delhi 110001', phone: '6000000000', gstin: '07AAAAA0000A1Z5', state: '07', opening_cash: R(25000) });
    const staff = [['Demo Owner', 'owner', 'owner'], ['Demo Manager', 'manager', 'manager'], ['Demo Sales', 'sales', 'sales'], ['Demo Inventory', 'inventory', 'inventory'], ['Demo Accounts', 'accounts', 'accountant'], ['Demo Warehouse', 'warehouse', 'warehouse']].map(([name, username, role]) => saveUser(db, { name, username, role, password: 'demo1234' }));
    const as = (i) => ({ db, user: { id: staff[i], name: '', role: ['owner', 'manager', 'sales', 'inventory', 'accountant', 'warehouse'][i] } }), owner = as(0);
    const cats = Object.fromEntries(db.all('SELECT * FROM categories').map((c) => [c.name, c])), at0 = `${start} 09:00:00`;
    const suppliers = SUPPLIERS.map(([name, brands], i) => ({ brands, id: db.insert('suppliers', { name, contact: pick(FIRST), phone: `60000001${10 + i}`, state: i === 2 ? '06' : '07', credit_days: 30, created_at: at0 }) }));
    let serial = 1000; const serials = (p, n) => p.track_serial ? Array.from({ length: n }, () => `${p.model}-${++serial}`) : [];
    const goods = PRODUCTS.map(([cat, brand, name, price, cost, monthly, o], i) => {
      const id = saveProduct(owner, { name, brand, category_id: cats[cat].id, price: R(price), mrp: R(price * 1.18), cost: Math.round(cost * 100), min_stock: 0, barcode: `890000${String(i + 1).padStart(7, '0')}`, location: `${'ABCDEF'[i % 6]}${(i % 5) + 1}`, supplier_id: suppliers.find((x) => x.brands.includes(brand)).id, ...o, pack_price: o.pack_price ? R(o.pack_price) : 0 }).id;
      return { id, monthly, season: SEASON[cats[cat].season], supplier: suppliers.find((x) => x.brands.includes(brand)), row: () => db.get('SELECT * FROM products WHERE id=?', id), step: o.pack_size || 1 };
    });
    const people = Array.from({ length: 70 }, (_, i) => db.insert('customers', { name: `${FIRST[i % 20]} ${LAST[(i * 3 + Math.floor(i / 20)) % 8]}`, phone: `60000002${10 + i}`, state: '07', credit_limit: i % 4 ? 0 : R(20000), offers_ok: i % 3 ? 1 : 0, created_at: at0 }));
    const firms = FIRMS.map(([name, credit_limit], i) => db.insert('customers', { name, phone: `60000003${10 + i}`, state: '07', credit_limit, offers_ok: 1, created_at: at0 }));
    const team = STAFF.map(([name, job, salary, commission_pct, login]) => saveStaff(owner, { name, job, salary: R(salary), commission_pct, joined: start, user_id: login && staff[login] }).id);
    ownerMoney(owner, { type: 'invest', mode: 'bank', amount: R(2800000), date: start, note: 'Starting capital' });

    let bill = 100;
    const restock = (d, list) => {
      for (const sup of suppliers) {
        const items = list.filter((g) => g.supplier === sup).map((g) => { const p = g.row(), pace = g.monthly * g.season[Number(addDays(d, 20).slice(5, 7)) - 1], need = Math.max(g.monthly ? pace * 1.9 : 2, 2) - p.available; const qty = Math.max(1, Math.ceil(need / g.step)) * g.step; return { product_id: g.id, qty, cost: PRODUCTS[goods.indexOf(g)][4] * 100 * (1 + (rnd() - .5) * .03), serials: serials(p, qty) }; });
        if (items.length) createPurchase(as(3), { supplier_id: sup.id, supplier_invoice: `S-${++bill}`, date: d, receive: true, items });
      }
    };
    restock(start, goods);
    for (let d = start; d < today; d = addDays(d, 1)) {
      const month = Number(d.slice(5, 7)) - 1, sunday = new Date(d + 'T12:00').getDay() === 0;
      if (new Date(d + 'T12:00').getDay() === 1 && d <= addDays(today, -2)) restock(d, goods.filter((g) => g.monthly && g.row().available < g.monthly * g.season[month] * .7));
      const basket = []; // what sold today, spread over bills
      for (const g of goods) { const rate = (g.monthly * g.season[month] * (sunday ? 1.5 : .92)) / 30 / (g.step >= 90 ? 30 : g.monthly > 50 ? 6 : 1); let n = Math.floor(rate) + (rnd() < rate % 1 ? 1 : 0); while (n--) basket.push([g, g.step >= 90 ? (rnd() < .3 ? g.step : int(5, 45)) : g.monthly > 50 ? int(2, 10) : 1]); }
      while (basket.length) {
        const items = new Map(); for (let k = int(1, 3); k && basket.length; k--) { const [g, q] = basket.splice(int(0, basket.length - 1), 1)[0]; items.set(g, (items.get(g) ?? 0) + q); }
        const lines = [];
        for (const [g, q] of items) { const p = g.row(), qty = Math.min(q, Math.floor(p.available)); if (qty > 0) lines.push({ product_id: g.id, qty, serials: p.track_serial ? db.all("SELECT serial FROM serials WHERE product_id=? AND status='available' LIMIT ?", g.id, qty).map((x) => x.serial) : [], ...(rnd() < .15 && p.price > 1e5 ? { discount: R((p.price * qty) / 100 * .03) } : {}) }); }
        if (!lines.length) continue;
        const firm = rnd() < .16, customer_id = firm ? pick(firms) : rnd() < .6 ? pick(people) : null, base = { items: lines, date: d, customer_id };
        const total = quoteTotal(owner, base), limit = customer_id ? db.val('SELECT credit_limit FROM customers WHERE id=?', customer_id) - customerBalance(db, customer_id) : 0;
        const credit = customer_id && limit > 0 && rnd() < (firm ? .8 : .5) ? Math.min(limit, R((total / 100) * (firm ? 1 : .5))) : 0, pay = total - credit, r = rnd();
        createSale({ db, user: { id: staff[pick([1, 2, 2, 2])], role: 'manager' } }, { ...base, payments: pay ? [{ mode: r < .38 ? 'cash' : r < .8 ? 'upi' : r < .93 ? 'card' : 'bank', amount: pay }] : [] });
      }
      for (const c of [...firms, ...people]) if (rnd() < .035) { const b = customerBalance(db, c); if (b > 0 && c !== firms[2] && c !== people[8]) customerPayment(as(4), { customer_id: c, date: d, mode: pick(['cash', 'upi', 'bank']), amount: rnd() < .6 ? b : Math.max(100, R((b / 100) * .5)) }); }
      const date = Number(d.slice(8)), weekday = new Date(d + 'T12:00').getDay();
      mark(owner, { date: d, marks: team.map((id, i) => ({ staff_id: id, status: weekday === i + 2 ? 'off' : (date * 7 + month * 5 + i * 11) % 41 === 0 ? 'absent' : (date * 5 + month * 3 + i * 7) % 47 === 0 ? 'half' : (date + month * 9 + i * 13) % 53 === 0 ? 'leave' : 'present' })) });
      if (date === 1 && d > start) team.forEach((id, i) => { const { total } = makeSalary(owner, { staff_id: id, month: addDays(d, -1).slice(0, 7) }), due = total - (i === 2 ? R(2000) : 0); if (due > 0) payStaff(owner, { staff_id: id, date: d, mode: 'bank', amount: due, note: 'Salary' }); });
      if (date === 16) payStaff(owner, { staff_id: team[2], date: d, mode: 'cash', amount: R(2000), note: 'Advance' });
      if (date === 1) { expense(owner, { date: d, mode: 'bank', amount: R(38000), category: 'Rent' }); expense(owner, { date: d, mode: 'upi', amount: R(int(6000, 11500)), category: 'Electricity' }); expense(owner, { date: d, mode: 'upi', amount: R(1499), category: 'Phone & internet' }); }
      if (date % 6 === 0) expense(owner, { date: d, mode: 'cash', amount: R(int(500, 2200)), category: 'Transport & delivery' });
      if (date % 9 === 0) expense(owner, { date: d, mode: 'cash', amount: R(int(150, 500)), category: 'Tea & refreshments' });
      if (date === 12) for (const x of suppliersWithBalance(db)) if (x.balance > 0) supplierPayment(as(4), { supplier_id: x.id, date: d, mode: 'bank', amount: R((x.balance / 100) * .8), reference: 'NEFT' });
      if (date === 25) ownerMoney(owner, { type: 'withdraw', date: d, mode: 'bank', amount: R(40000), note: 'Home expenses' });
      if (date % 5 === 0) { const have = (m) => db.val("SELECT ifnull(sum(CASE dir WHEN 'in' THEN amount ELSE -amount END),0) FROM money WHERE mode=? AND void IS NULL", m); for (const m of ['cash', 'upi', 'card']) { const extra = have(m) - (m === 'cash' ? R(10000) : 0); if (extra > R(15000)) ownerMoney(owner, { type: 'transfer', date: d, mode: m, to: 'bank', amount: extra, note: m === 'cash' ? 'Cash deposited' : 'Settlement' }); } }
    }
    // Record times follow the bill dates, so ledgers, stock history and forecasts read like a real year
    const clock = (col, id) => `${col}||printf(' %02d:%02d:00', 10+${id}%10, ${id}*7%60)`;
    db.run(`UPDATE sales SET created_at=${clock('date', 'id')}`); db.run(`UPDATE purchases SET created_at=${clock('date', 'id')}`); db.run(`UPDATE money SET created_at=${clock('date', 'id')}`);
    db.run("UPDATE money SET created_at=(SELECT created_at FROM sales WHERE id=ref_id) WHERE ref_type='sale'"); db.run('UPDATE products SET created_at=?', at0);
    db.run("UPDATE stock_moves SET at=(SELECT created_at FROM sales WHERE id=ref_id) WHERE type='sale'"); db.run("UPDATE stock_moves SET at=(SELECT created_at FROM purchases WHERE id=ref_id) WHERE type='purchase'");

    for (const g of goods) db.update('products', g.id, { min_stock: Math.ceil(g.monthly * .2) });

    // Today and what is still open
    mark(owner, { date: today, marks: team.slice(0, 3).map((staff_id) => ({ staff_id, status: 'present' })) });
    for (const g of goods) if (['LED bulb 9 W', 'BLDC ceiling fan 1200 mm', 'Quartz heater 800 W'].includes(g.row().name) && g.row().available < 8) restock(today, [g]);
    const sell = (names, x = {}) => { const items = names.map(([n, qty]) => { const g = goods.find((y) => y.row().name === n), p = g.row(); return p.available >= qty && { product_id: g.id, qty, serials: p.track_serial ? db.all("SELECT serial FROM serials WHERE product_id=? AND status='available' LIMIT ?", g.id, qty).map((y) => y.serial) : [] }; }).filter(Boolean); if (!items.length) return null; const b = { items, date: today, ...x }; return createSale(as(1), { ...b, payments: [{ mode: x.mode ?? 'upi', amount: quoteTotal(owner, b) }] }).id; };
    sell([['LED bulb 9 W', 4], ['Bulb holder', 4]], { mode: 'cash' }); const recent = sell([['Quartz heater 800 W', 1]], { customer_id: people[3] }); sell([['Smart LED TV 32 inch', 1]], { customer_id: people[11], mode: 'card' }); sell([['FR copper wire 1.5 sq mm', 90], ['Modular switch 6 A', 12]], { customer_id: firms[1] }); sell([['Mixer grinder 750 W', 1]], { customer_id: people[21] });
    if (recent) returnSale(as(1), { sale_id: recent, reason: 'Wanted the bigger model', refund_mode: 'upi', items: [{ item_id: db.val('SELECT id FROM sale_items WHERE sale_id=?', recent), qty: 1 }] });
    const fan = goods.find((g) => g.row().name === 'Ceiling fan 1200 mm'), heater = goods.find((g) => g.row().name === 'Storage geyser 15 L');
    if (fan.row().available > 3) adjust(owner, { product_id: fan.id, type: 'damage', qty: 1, note: 'Blade bent while unpacking' });
    if (heater.row().available > 1) reserve(owner, { customer_id: people[14], product_id: heater.id, qty: 1, until: addDays(today, 4), note: 'Will collect after the plumber visits' });
    createPurchase(as(3), { supplier_id: suppliers[1].id, supplier_invoice: '', date: today, items: [{ product_id: heater.id, qty: 10, cost: 505000 }] });
    const sold = db.all("SELECT i.* FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE i.warranty_until>? AND i.serials<>'[]' AND s.customer_id IS NOT NULL ORDER BY i.id DESC LIMIT 30", today);
    [['Not cooling properly', 'sent to company'], ['No display after power cut', 'open'], ['Makes noise', 'ready']].forEach(([issue, status], i) => { const it = sold[i * 6 + 3]; if (!it) return; const c = addClaim(owner, { sale_item_id: it.id, serial: JSON.parse(it.serials)[0], issue }); if (status !== 'open') updateClaim(owner, c.id, { status }); });
    for (const [c, days] of [[firms[2], 3], [people[8], 1]]) { const b = customerBalance(db, c); if (b > 0) addPromise(owner, { customer_id: c, amount: Math.max(100, R(b / 200)), date: addDays(today, days), note: 'Said on the phone' }); }
    saveScheme(owner, { name: 'LED fortnight', kind: 'percent', value: 10, category_id: cats['Panels & downlights'].id, starts: addDays(today, -5), ends: addDays(today, 10) });
    saveScheme(owner, { name: 'Winter geyser offer', kind: 'flat', value: R(300), category_id: cats['Water heaters'].id, starts: addDays(today, -20), ends: addMonths(today, 1) });
    const door = saveCamera(owner, { name: 'Shop door', area: 'Front door' }).id, godown = saveCamera(owner, { name: 'Godown', area: 'Loading side' }).id, ago = (m) => now(new Date(Date.now() - m * 60e3));
    db.insert('cctv_events', { camera_id: door, at: ago(2), dir: 'out', product_id: goods.find((g) => g.row().name === 'Mixer grinder 750 W').id, qty: 1, note: 'Sample' });
    db.insert('cctv_events', { camera_id: godown, at: ago(180), dir: 'out', product_id: goods.find((g) => g.row().name === 'Tubular battery 150 Ah').id, qty: 1, note: 'Sample' });
    queueReminders(db);
  });
}
const quoteTotal = (ctx, b) => quote(ctx, b).total;
