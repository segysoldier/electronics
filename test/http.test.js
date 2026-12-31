import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { createApp } from '../server.js';

const dir = mkdtempSync(join(tmpdir(), 'erp-')), { server, db } = createApp({ dir, setupCode: 'abc123' });
let base; const jar = {};
const call = async (who, method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar[who] ? { cookie: jar[who] } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); if (c) jar[who] = c.split(';')[0];
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
};
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} ${a[2]}: ${JSON.stringify(r.data)}`); return r.data; };
before(async () => { await new Promise((f) => server.listen(0, '127.0.0.1', f)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { server.closeAllConnections(); server.close(); db.raw.close(); rmSync(dir, { recursive: true, force: true }); });

test('setup needs the code and works once', async () => {
  const b = { name: 'Boss', username: 'boss', password: 'long-enough', shop: 'Test shop' };
  assert.equal((await call('x', 'POST', '/setup', { ...b, code: 'no' })).status, 403);
  await ok('owner', 'POST', '/setup', { ...b, code: 'abc123' });
  assert.equal((await call('x', 'POST', '/setup', { ...b, code: 'abc123' })).status, 409);
  assert.equal((await ok('owner', 'GET', '/me')).user.role, 'owner');
});
test('sign-in is checked, limited and ends', async () => {
  assert.equal((await call('x', 'GET', '/products')).status, 401);
  assert.equal((await call('x', 'POST', '/login', { username: 'boss', password: 'wrong-one' })).status, 401);
  const r = await call('tmp', 'POST', '/login', { username: 'BOSS', password: 'long-enough' });
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const old = jar.tmp; await ok('tmp', 'POST', '/logout', {}); jar.tmp = old;
  assert.equal((await call('tmp', 'GET', '/me')).status, 401);
});
test('another website, wrong content and unknown paths are refused', async () => {
  assert.equal((await call('owner', 'POST', '/categories', { grp: 'A', name: 'B' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('owner', 'POST', '/categories', { grp: 'A', name: 'B' }, { origin: 'null' })).status, 403);
  assert.equal((await fetch(base + '/categories', { method: 'POST', body: 'grp=A', headers: { cookie: jar.owner, 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal((await call('owner', 'GET', '/nothing')).status, 404);
  assert.equal((await call('owner', 'DELETE', '/categories')).status, 405);
  for (const p of ['/../server.js', '/..%2f..%2fserver.js', '/%2e%2e/data/shop.db']) assert.doesNotMatch(await (await fetch(base.replace('/api', '') + p)).text(), /createServer|SQLite format/);
});

const ROLES = ['manager', 'sales', 'inventory', 'accountant', 'warehouse'];
test('each role reaches only its own pages', async () => {
  for (const role of ROLES) { await ok('owner', 'POST', '/users', { name: role, username: role, password: 'long-enough', role }); await ok(role, 'POST', '/login', { username: role, password: 'long-enough' }); }
  const may = {
    '/reports/pnl': ['manager', 'accountant'], '/cashbook': ['manager', 'accountant'], '/insights': ['manager', 'inventory'], '/suppliers': ['manager', 'inventory', 'accountant', 'warehouse'], '/customers': ['manager', 'sales', 'accountant'],
    '/sales': ['manager', 'sales', 'accountant'], '/messages': ['manager'], '/cctv': ['manager', 'inventory', 'warehouse'], '/settings': [], '/users': [], '/audit': [], '/backup': [],
    '/attendance': ['manager', 'accountant'], '/staff': ['accountant'], '/salary': ['accountant'], '/sellers': ['manager', 'sales'],
  };
  for (const [path, who] of Object.entries(may)) for (const role of ROLES) assert.equal((await call(role, 'GET', path)).status, who.includes(role) ? 200 : 403, `${role} ${path}`);
  assert.equal((await call('manager', 'POST', '/users', { name: 'x', username: 'x', password: 'long-enough', role: 'owner' })).status, 403);
});
test('salaries stay with the owner and the accountant', async () => {
  const s = await ok('owner', 'POST', '/staff', { name: 'Helper Asha', joined: '2026-01-01', salary: 1234500 });
  for (const role of ['manager', 'accountant']) assert.equal((await call(role, 'POST', '/staff', { name: 'x', joined: '2026-01-01' })).status, 403);
  await ok('accountant', 'POST', '/staff-payments', { staff_id: s.id, amount: 7000, mode: 'cash', note: 'for the wedding' });
  assert.doesNotMatch(JSON.stringify(await ok('manager', 'GET', '/cashbook')), /wedding|Asha/); assert.doesNotMatch(JSON.stringify([await ok('manager', 'GET', '/attendance'), await ok('sales', 'GET', '/sellers')]), /1234500|7000/);
  assert.match(JSON.stringify(await ok('accountant', 'GET', '/cashbook')), /Helper Asha/); assert.equal((await call('manager', 'GET', `/staff/${s.id}/ledger`)).status, 403);
});
test('purchase prices never reach sales or warehouse staff', async () => {
  const cat = (await ok('owner', 'GET', '/categories'))[0].id, p = (await ok('owner', 'POST', '/products', { name: 'Secret fan', category_id: cat, price: 200000, cost: 123457, opening: 5, barcode: '555' })).id;
  const bill = (await ok('sales', 'POST', '/sales', { items: [{ product_id: p, qty: 1 }], payments: [{ mode: 'cash', amount: 200000 }] })).id;
  for (const role of ['sales', 'warehouse']) for (const path of ['/products', `/products/${p}`, '/scan?code=555', '/dashboard', '/sales', `/sales/${bill}`, '/purchases', '/categories']) assert.doesNotMatch(JSON.stringify((await call(role, 'GET', path)).data), /123457|"(cost|profit|value)"/, `${role} ${path}`);
  const q = await ok('sales', 'POST', '/sales/quote', { items: [{ product_id: p, qty: 1 }] }); assert.ok(!('profit' in q) && !('cost' in q)); assert.deepEqual(q.below_cost, []);
  assert.equal((await call('sales', 'POST', '/sales', { items: [{ product_id: p, qty: 1, price: 100 }], payments: [{ mode: 'cash', amount: 100 }] })).status, 403);
  assert.equal((await call('sales', 'POST', '/sales/return', { sale_id: bill, items: [], reason: 'x' })).status, 403);
});
test('a save sent twice after a lost connection counts once', async () => {
  const cust = (await ok('owner', 'POST', '/customers', { name: 'Asha', phone: '9000000001' })).id, h = { 'x-request-id': 'a'.repeat(32) }, pay = { customer_id: cust, amount: 5000, mode: 'cash' };
  const first = await call('owner', 'POST', '/customer-payments', pay, h), again = await call('owner', 'POST', '/customer-payments', pay, h);
  assert.deepEqual(again.data, first.data); assert.equal((await ok('owner', 'GET', `/customers/${cust}/ledger`)).balance, -5000);
  await ok('owner', 'POST', '/customer-payments', pay, { 'x-request-id': 'b'.repeat(32) }); assert.equal((await ok('owner', 'GET', `/customers/${cust}/ledger`)).balance, -10000);
});
test('cameras need their key, and only the owner sees it', async () => {
  await ok('owner', 'POST', '/cameras', { name: 'Door', snapshot_url: 'http://u:hidden-pass@127.0.0.1:1/x' });
  const [cam] = await ok('owner', 'GET', '/cameras'); assert.doesNotMatch(JSON.stringify(cam), /hidden-pass/);
  assert.ok(!('key' in (await ok('warehouse', 'GET', '/cameras'))[0]));
  assert.equal((await call('x', 'POST', '/camera-event', { dir: 'out' }, { 'x-camera-key': 'bad' })).status, 401);
  await ok('nobody', 'POST', '/camera-event', { dir: 'out' }, { 'x-camera-key': cam.key });
  assert.equal((await call('nobody', 'POST', '/camera-event', { dir: 'out', image: Buffer.from('<svg onload=1>').toString('base64') }, { 'x-camera-key': cam.key })).status, 400);
});
test('a saved WhatsApp token is never sent back', async () => {
  await ok('owner', 'PUT', '/settings/whatsapp', { phone_id: '123', token: 'very-secret-token', templates: {} });
  assert.doesNotMatch(JSON.stringify(await ok('owner', 'GET', '/settings')), /very-secret/);
});
test('WhatsApp reports are believed only when signed', async () => {
  const put = (b) => ok('owner', 'PUT', '/settings/whatsapp', { phone_id: '123', templates: { reminder: 'due' }, ...b }), body = JSON.stringify({ entry: [] });
  const post = (key) => fetch(base + '/whatsapp-webhook', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + createHmac('sha256', key).update(body).digest('hex') } });
  assert.equal((await post('')).status, 403); await put({ app_secret: 'app-very-secret' });
  assert.equal((await post('guess')).status, 403); assert.equal((await post('app-very-secret')).status, 200);
  const { whatsapp } = await ok('owner', 'GET', '/settings'); assert.doesNotMatch(JSON.stringify(whatsapp), /very-secret/);
  assert.equal((await call('x', 'GET', '/whatsapp-webhook?hub.verify_token=bad&hub.challenge=5')).status, 403);
  assert.equal((await ok('x', 'GET', `/whatsapp-webhook?hub.verify_token=${whatsapp.verify}&hub.challenge=57`)), 57);
  assert.deepEqual((await ok('owner', 'GET', '/me')).whatsapp, ['reminder']);
});
test('people change their own password, and a price change is written down', async () => {
  assert.equal((await call('warehouse', 'PUT', '/me/password', { old: 'nope-nope', password: 'brand-new-1' })).status, 400);
  await ok('warehouse', 'PUT', '/me/password', { old: 'long-enough', password: 'brand-new-1' }); assert.equal((await call('warehouse', 'GET', '/me')).status, 401);
  const p = (await ok('owner', 'GET', '/products?q=Secret'))[0]; await ok('manager', 'PUT', `/products/${p.id}`, { ...p, active: true, price: 190000 });
  assert.match((await ok('owner', 'GET', '/audit'))[0].action, /price ₹2,000 to ₹1,900$/);
  assert.ok(!('phone' in ((await ok('manager', 'POST', '/reservations', { customer_id: 1, product_id: p.id, qty: 1 })) && (await ok('inventory', 'GET', '/reservations'))[0])));
});
test('owner can download a backup that opens', async () => {
  const r = await fetch(base + '/backup', { headers: { cookie: jar.owner } }), b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.subarray(0, 15).toString(), 'SQLite format 3');
});
test('changing a password signs that person out', async () => {
  const u = (await ok('owner', 'GET', '/users')).find((x) => x.username === 'sales');
  await ok('owner', 'PUT', `/users/${u.id}`, { ...u, active: true, password: 'a-new-password' });
  assert.equal((await call('sales', 'GET', '/me')).status, 401);
});
test('too many sign-in tries are slowed', async () => {
  let last; for (let i = 0; i < 25; i++) last = await call('x', 'POST', '/login', { username: 'nobody', password: 'wrong-pass' }); assert.equal(last.status, 429);
});
