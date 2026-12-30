// The whole app in one browser tab: the same server code answers, on a made-up shop that is gone when the page is refreshed.
import { openDb, shop } from '../../lib/db.js';
import { seed } from '../../lib/demo.js';
import { ROUTES } from '../../lib/api.js';
import { can } from '../../lib/auth.js';
import { fail, now } from '../../lib/util.js';

const db = openDb(':memory:'); seed(db);
const who = 'demo-user'; // sign-in is only for show, so a visitor can look at each role
const NO = [/^PUT \/settings\/whatsapp/, /^(POST|PUT) \/users/, /^(POST|PUT) \/cameras/, /snapshot$/];

async function answer(method, url, body) {
  const path = url.pathname.slice(4), q = Object.fromEntries(url.searchParams);
  if (path === '/status') return { setup: false, demo: 'Demo with made-up data. It runs only in this tab: nothing you type is sent anywhere, and refreshing starts it again.', shop: shop(db).name };
  if (path === '/login') { const u = db.get('SELECT username FROM users WHERE username=?', String(body.username ?? '')); if (!u || body.password !== 'demo1234') fail('Wrong username or password', 401); sessionStorage.setItem(who, u.username); return { ok: true }; }
  if (path === '/logout') { sessionStorage.setItem(who, ''); return { ok: true }; }
  const user = db.get('SELECT id,name,username,role FROM users WHERE username=?', sessionStorage.getItem(who) ?? 'owner') ?? fail('Please sign in', 401);
  if (NO.some((re) => re.test(`${method} ${path}`))) fail('This part is switched off in the demo. It works in the real app.');
  for (const r of ROUTES) {
    const m = r.method === method && r.re.exec(path); if (!m) continue;
    if (!can(user, r.perm)) fail('You do not have access to this', 403);
    delete body.image; // pictures need the server's disk
    const run = () => r.fn({ db, user, q, p: m.groups ?? {}, body, dir: '' });
    if (method === 'GET' || path === '/sales/quote') return run();
    const log = (o) => db.insert('audit', { at: now(), user_id: user.id, action: `${method} ${path}${o?.id ? ` → ${o.id}` : ''}${o?.note ? ` · ${o.note}` : ''}` });
    const out = db.tx(() => { const o = run(); if (!(o instanceof Promise)) log(o); return o; });
    if (out instanceof Promise) log(await out);
    return (await out) ?? { ok: true };
  }
  fail('Not found', 404);
}
const real = window.fetch.bind(window);
window.fetch = async (to, o = {}) => {
  const url = new URL(to, location.origin); if (!url.pathname.startsWith('/api/')) return real(to, o);
  // The sample phone numbers could belong to somebody, so WhatsApp opens without one
  const reply = (data, status) => new Response(JSON.stringify(data).replaceAll(/wa\.me\/\d+/g, 'wa.me/'), { status });
  try { return reply(await answer(o.method ?? 'GET', url, JSON.parse(o.body ?? '{}')), 200); } catch (e) { if (!e.status) console.error(e); return reply({ error: e.status ? e.message : 'Something went wrong in the demo. Refresh the page to start again.' }, e.status ?? 500); }
};
document.addEventListener('click', (e) => { if (e.target.closest?.('a[href="/api/backup"]')) { e.preventDefault(); e.target.closest('a').textContent = 'Backups work in the real app, not in the demo'; } }, true);
await import('../src/main.jsx');
