import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fail, str, num, now, oneOf, addDays, day } from './util.js';
import { shop } from './db.js';

export function saveCamera({ db }, b, id) {
  const url = str(b.snapshot_url, 'Picture address', { max: 500 });
  if (url && !/^https?:\/\//.test(url)) fail('Picture address must start with http:// or https://');
  const row = { name: str(b.name, 'Name', { required: true }), area: str(b.area, 'Area'), active: b.active === false ? 0 : 1 };
  if (url || !id || b.clear_url) row.snapshot_url = url;
  if (id) db.update('cameras', id, row); else id = db.insert('cameras', { ...row, key: randomBytes(18).toString('hex') });
  return { id };
}
export async function snapshot(db, id) {
  const c = db.get('SELECT * FROM cameras WHERE id=? AND active=1', id);
  if (!c?.snapshot_url) fail('This camera has no picture address', 404);
  const u = new URL(c.snapshot_url), headers = {};
  if (u.username) { headers.authorization = 'Basic ' + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64'); u.username = u.password = ''; }
  // shortcut: Basic sign-in only. Some Hikvision models need Digest; switch the camera to "digest/basic" or add Digest here.
  const [r, buf] = await fetch(u, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) }).then(async (r) => [r, Buffer.from(await r.arrayBuffer())]).catch(() => fail('The camera did not answer', 502));
  if (!r.ok) fail(`The camera answered ${r.status}`, 502);
  return imageType(buf) ? buf : fail('The camera did not send a picture', 502);
}
const imageType = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(0, 4).toString('latin1') === '\x89PNG' ? 'image/png' : null);
export { imageType };

export function addEvent(ctx, b, dir) {
  const { db } = ctx, cam = db.get('SELECT * FROM cameras WHERE id=? AND active=1', b.camera_id ?? 0) ?? fail('Choose a camera');
  if (b.product_id && !db.get('SELECT 1 FROM products WHERE id=?', b.product_id)) fail('Product not found');
  let image = '';
  if (b.image) {
    const buf = Buffer.from(String(b.image).replace(/^data:image\/\w+;base64,/, ''), 'base64'), type = imageType(buf) ?? fail('Picture must be JPEG or PNG');
    mkdirSync(dir, { recursive: true });
    image = `${randomBytes(12).toString('hex')}.${type === 'image/png' ? 'png' : 'jpg'}`;
    writeFileSync(join(dir, image), buf);
  }
  const id = db.insert('cctv_events', { camera_id: cam.id, at: now(), dir: oneOf(b.dir, ['in', 'out'], 'Direction'), product_id: b.product_id || null, qty: num(b.qty || 1, 'Quantity', { max: 1e6 }), note: str(b.note, 'Note'), image });
  reconcile(db);
  return db.get('SELECT id,status FROM cctv_events WHERE id=?', id);
}
const local = (ms) => now(new Date(ms));
// A bill covers only as many pieces of a product as it lists. Movement with no known product matches any bill at that time.
// Goods seen leaving should have a bill close to that time; goods seen arriving should have a purchase or a return.
export function reconcile(db, at = Date.now()) {
  const span = shop(db).cctv_window_min * 60e3;
  db.tx(() => {
    for (const e of db.all("SELECT * FROM cctv_events WHERE status='checking' ORDER BY id")) {
      const t = new Date(e.at.replace(' ', 'T')).getTime(), types = e.dir === 'out' ? ['sale', 'purchase return'] : ['purchase', 'sale return', 'opening', 'found'];
      const hit = db.get(`SELECT type, ref_id, id FROM stock_moves m WHERE type IN (${types.map(() => '?')}) AND at BETWEEN ? AND ? AND (? IS NULL OR (product_id=? AND qty>=?+ifnull((SELECT sum(x.qty) FROM cctv_events x WHERE x.match_type=m.type AND x.match_id=ifnull(m.ref_id,m.id) AND x.product_id=m.product_id),0)))
        ORDER BY abs(julianday(at)-julianday(?)) LIMIT 1`, ...types, local(t - span), local(t + span), e.product_id, e.product_id, e.qty, e.at);
      if (hit) db.update('cctv_events', e.id, { status: 'matched', match_type: hit.type, match_id: hit.ref_id ?? hit.id });
      else if (at > t + span) db.update('cctv_events', e.id, { status: 'alert' });
    }
  });
}
export function listEvents(db, q) {
  reconcile(db);
  return db.all(`SELECT e.*, c.name camera, p.name product, u.name reviewer, CASE e.match_type WHEN 'sale' THEN (SELECT no FROM sales WHERE id=e.match_id) WHEN 'purchase' THEN (SELECT no FROM purchases WHERE id=e.match_id) WHEN 'opening' THEN 'Opening stock' WHEN 'found' THEN 'Stock count' ELSE (SELECT no FROM returns WHERE id=e.match_id) END match_no
    FROM cctv_events e JOIN cameras c ON c.id=e.camera_id LEFT JOIN products p ON p.id=e.product_id LEFT JOIN users u ON u.id=e.reviewed_by WHERE ? IN ('', e.status) ORDER BY e.id DESC LIMIT 200`, q.status ?? '');
}
export function review(ctx, id, b) {
  const e = ctx.db.get("SELECT * FROM cctv_events WHERE id=? AND status='alert'", id) ?? fail('This alert is already closed');
  ctx.db.update('cctv_events', e.id, { status: 'cleared', review: str(b.review, 'What happened', { required: true, max: 500 }), reviewed_by: ctx.user.id });
}
// Pictures of matched movements are kept 30 days; pictures behind an alert are kept
export function cleanImages(db, dir) {
  for (const e of db.all("SELECT id,image FROM cctv_events WHERE image<>'' AND status='matched' AND at<?", addDays(day(), -30))) {
    if (existsSync(join(dir, e.image))) unlinkSync(join(dir, e.image));
    db.update('cctv_events', e.id, { image: '' });
  }
}
