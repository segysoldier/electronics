import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync, statSync, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import { networkInterfaces } from 'node:os';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { openDb, shop } from './lib/db.js';
import { AppError, fail, day, now, addDays } from './lib/util.js';
import { ROUTES } from './lib/api.js';
import { can, login, sessionUser, endSession, saveUser, setPassword, startSession } from './lib/auth.js';
import { addEvent, reconcile, cleanImages, imageType } from './lib/cctv.js';
import { dailyReminders, signed, unstick, webhook } from './lib/whatsapp.js';

const ROOT = dirname(fileURLToPath(import.meta.url)), PUBLIC = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
const HEADERS = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
  // React components set inline style attributes, so styles need 'unsafe-inline'; scripts do not.
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
const MAX_BODY = 3e6;

async function readRaw(req) {
  if (!/^application\/json/.test(req.headers['content-type'] ?? '')) fail('Send JSON', 415);
  const chunks = []; let size = 0;
  for await (const c of req) { if ((size += c.length) > MAX_BODY) fail('That is too large', 413); chunks.push(c); }
  return Buffer.concat(chunks);
}
function parse(raw) {
  try { const b = JSON.parse(raw.toString() || '{}'); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* falls through */ }
  fail('The request was not understood');
}
const readBody = async (req) => parse(await readRaw(req));
const cookie = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];

export function createApp({ dir, setupCode = '', https = false }) {
  const SENT = https ? { ...HEADERS, 'strict-transport-security': 'max-age=31536000' } : HEADERS;
  mkdirSync(dir, { recursive: true });
  const db = openDb(join(dir, 'shop.db')), files = new Map();
  unstick(db);
  const sid = (v, age) => `sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${https ? '; Secure' : ''}`;
  const open = () => !db.get('SELECT 1 FROM users');
  const address = (req) => (https && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  let hits = { at: 0, n: new Map() };
  const limit = (req, max) => { // sign-in and camera calls, per address per minute
    const t = Math.floor(Date.now() / 60e3), ip = address(req);
    if (hits.at !== t) hits = { at: t, n: new Map() };
    const n = (hits.n.get(ip) ?? 0) + 1; hits.n.set(ip, n);
    if (n > max) fail('Too many tries. Wait a minute.', 429);
  };
  const send = (res, status, data, headers = {}) => {
    const image = data?.$image;
    if (image) { res.writeHead(status, { ...SENT, 'content-type': imageType(image), 'cache-control': 'no-store' }); return res.end(image); }
    res.writeHead(status, { ...SENT, 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(data ?? { ok: true }));
  };

  async function api(req, res, url) {
    const path = url.pathname.slice(4), q = Object.fromEntries(url.searchParams), write = req.method !== 'GET';
    if (write && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) fail('Blocked: request came from another website', 403);
    if (path === '/health') return send(res, 200, { ok: true });
    if (path === '/status') return send(res, 200, { setup: open(), code: open() && Boolean(setupCode), demo: db.setting('demo', false), shop: shop(db).name });
    if (path === '/setup' && write) {
      limit(req, 20); const b = await readBody(req);
      if (!open()) fail('This shop is already set up', 409);
      if (setupCode && b.code !== setupCode) fail('Setup code is wrong. It is shown where the server was started.', 403);
      const userId = db.tx(() => { const u = saveUser(db, { ...b, role: 'owner', active: true }); db.set('shop', { name: String(b.shop ?? '').trim().slice(0, 200) || fail('Shop name is required') }); return u; });
      return send(res, 200, null, { 'set-cookie': sid(startSession(db, userId), 1209600) });
    }
    if (path === '/login' && write) { limit(req, 20); const b = await readBody(req); return send(res, 200, null, { 'set-cookie': sid(login(db, b.username, b.password, address(req)), 1209600) }); }
    if (path === '/logout' && write) { endSession(db, cookie(req)); return send(res, 200, null, { 'set-cookie': sid('', 0) }); }
    if (path === '/camera-event' && write) { // for a CCTV recorder or detector that has no login
      limit(req, 120); const cam = db.get('SELECT id FROM cameras WHERE key=? AND active=1', String(req.headers['x-camera-key'] ?? '')) ?? fail('Camera key is wrong', 401);
      return send(res, 200, addEvent({ db, user: null }, { ...(await readBody(req)), camera_id: cam.id }, join(dir, 'cctv')));
    }
    if (path === '/whatsapp-webhook') { // delivery reports and opt-outs, straight from WhatsApp
      const c = db.setting('whatsapp', {});
      if (write) { const raw = await readRaw(req); if (!c.app_secret || !signed(c.app_secret, raw, req.headers['x-hub-signature-256'])) fail('Not allowed', 403); webhook(db, parse(raw)); return send(res, 200); }
      if (!c.verify || q['hub.verify_token'] !== c.verify) fail('Not allowed', 403);
      res.writeHead(200, { ...SENT, 'content-type': 'text/plain' }); return res.end(q['hub.challenge']);
    }
    const user = sessionUser(db, cookie(req)) || fail('Please sign in', 401);
    if (path === '/backup') {
      if (user.role !== 'owner') fail('Only the owner can download a backup', 403);
      const file = backup(db, dir, 'download');
      res.writeHead(200, { ...SENT, 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="shop-${day()}.db"`, 'content-length': statSync(file).size });
      return pipeline(createReadStream(file), res, () => unlinkSync(file));
    }
    const img = /^\/cctv-image\/([a-f0-9]{24}\.(?:jpg|png))$/.exec(path);
    if (img) { if (!can(user, 'cctv')) fail('You do not have access to this', 403); const f = join(dir, 'cctv', img[1]); return send(res, 200, { $image: existsSync(f) ? readFileSync(f) : fail('Not found', 404) }); }
    let seen = false;
    for (const r of ROUTES) {
      const m = r.re.exec(path); if (!m) continue; seen = true; if (r.method !== req.method) continue;
      if (!can(user, r.perm)) fail('You do not have access to this', 403);
      const body = write && req.method !== 'DELETE' ? await readBody(req) : {};
      const run = () => r.fn({ db, user, q, p: m.groups ?? {}, body, dir });
      if (!write || path === '/sales/quote') return send(res, 200, await run());
      const log = (out) => db.insert('audit', { at: now(), user_id: user.id, action: `${req.method} ${path}${out?.id ? ` → ${out.id}` : ''}${out?.note ? ` · ${out.note}` : ''}` });
      const once = /^[a-f0-9]{32}$/.exec(req.headers['x-request-id'] ?? '')?.[0], key = once && `${user.id}:${req.method} ${path}:${once}`;
      const before = key && db.val('SELECT reply FROM requests WHERE key=?', key);
      if (before) return send(res, 200, JSON.parse(before));
      const out = db.tx(() => {
        const o = run(); if (o instanceof Promise) return o; // talks to WhatsApp or a camera, so it cannot sit inside one transaction
        log(o); if (key) db.insert('requests', { key, reply: JSON.stringify(o ?? { ok: true }), at: now() }); return o;
      });
      if (out instanceof Promise) log(await out);
      return send(res, 200, await out);
    }
    fail(seen ? 'Not allowed' : 'Not found', seen ? 405 : 404);
  }
  function page(req, res, url) {
    let f = resolve(PUBLIC, '.' + decodeURIComponent(url.pathname));
    if (!f.startsWith(PUBLIC + sep) || !existsSync(f) || !statSync(f).isFile()) f = join(PUBLIC, extname(url.pathname) ? 'missing' : 'index.html');
    if (!existsSync(f)) { res.writeHead(404, SENT); return res.end('Not found'); }
    if (!files.has(f)) { const raw = readFileSync(f); files.set(f, { raw, gz: /\.(js|css|html|svg)$/.test(f) ? gzipSync(raw) : null }); }
    const { raw, gz } = files.get(f), zip = gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    res.writeHead(200, { ...SENT, 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': f.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding', ...(zip ? { 'content-encoding': 'gzip' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : zip ? gz : raw);
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url); else page(req, res, url);
    } catch (e) {
      const known = e instanceof AppError || e instanceof URIError;
      if (!known) console.error(now(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      send(res, known ? e.status ?? 400 : 500, { error: known && e.status ? e.message : 'Something went wrong. Nothing was saved. Please try again.' });
    }
  });
  server.requestTimeout = 30e3;
  return { server, db };
}

export function backup(db, dir, name = day()) {
  const to = join(dir, 'backups'); mkdirSync(to, { recursive: true });
  const file = join(to, `shop-${name}${name === 'download' ? '-' + randomBytes(6).toString('hex') : ''}.db`);
  if (!existsSync(file)) { // finished under another name first, so a half-written copy is never mistaken for a backup
    const part = file + '.part'; rmSync(part, { force: true }); db.raw.prepare('VACUUM INTO ?').run(part); renameSync(part, file);
  }
  if (name !== 'download') for (const old of readdirSync(to).filter((f) => /^shop-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -30)) unlinkSync(join(to, old));
  return file;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const demo = process.argv.includes('--demo'), lost = process.argv.indexOf('--new-password');
  const host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT) || (demo ? 4100 : 4000), local = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const dir = resolve(process.env.DATA_DIR || join(ROOT, 'data'), demo ? 'demo' : '');
  if (demo && !local) { console.error('The demo has a known password, so it only runs on this computer.'); process.exit(1); }
  if (lost > 0) { // for an owner who forgot theirs; whoever can run this can already read the data
    const db = openDb(join(dir, 'shop.db')), u = db.get('SELECT id FROM users WHERE username=?', process.argv[lost + 1] ?? ''), pw = randomBytes(9).toString('base64url');
    if (u) setPassword(db, u.id, pw);
    console.log(u ? `New password: ${pw}\nSign in with it, then choose your own under "Change password".` : `Write the username after --new-password. This shop has: ${db.all('SELECT username FROM users').map((x) => x.username).join(', ') || 'nobody yet'}`);
    process.exit(u ? 0 : 1);
  }
  const https = process.env.HTTPS_PROXY_MODE === '1', setupCode = local ? '' : process.env.SETUP_CODE || randomBytes(4).toString('hex');
  const { server, db } = createApp({ dir, setupCode, https });
  if (demo && !db.get('SELECT 1 FROM users')) { console.log('Preparing sample data...'); (await import('./lib/demo.js')).seed(db); }
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `The app is already running. Open http://localhost:${port}` : e); process.exit(1); });
  server.listen(port, host, () => {
    console.log(`\n  Ready. Open http://localhost:${port}\n`);
    if (!local && !https) for (const a of Object.values(networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`  From another device on this network: http://${a.address}:${port}`);
    if (demo) console.log('  Sample shop. Sign in as: owner / demo1234\n');
    if (setupCode && !db.get('SELECT 1 FROM users')) console.log(`  First-time setup code: ${setupCode}\n`);
  });
  const chores = async () => {
    try {
      backup(db, dir); reconcile(db); db.run('DELETE FROM requests WHERE at<?', addDays(day(), -1)); db.run('DELETE FROM sessions WHERE expires<?', Date.now());
      if (!demo && db.setting('reminded') !== day() && new Date().getHours() >= shop(db).reminder_hour) { db.set('reminded', day()); cleanImages(db, join(dir, 'cctv')); await dailyReminders(db); }
    } catch (e) { console.error(now(), 'daily work', e); }
  };
  chores(); setInterval(chores, 10 * 60e3).unref();
  const stop = () => { server.close(() => { db.raw.close(); process.exit(0); }); server.closeAllConnections(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
