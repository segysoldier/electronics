import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail, str, day, now, addDays, rupees, oneOf } from './util.js';
import { shop } from './db.js';
import { receivables, customerBalance } from './money.js';
import { customerGroups } from './insights.js';

export const KINDS = ['invoice', 'payment', 'reminder', 'offer', 'warranty'];
// WhatsApp accepts a message without an approved template but does not deliver it outside a 24 hour chat, so a kind with no template is never sent this way
const api = (db, kind) => { const c = db.setting('whatsapp', {}); return c.token && c.phone_id && c.templates?.[kind] ? c : null; };
export const apiReady = (db, kind) => Boolean(api(db, kind));
export const waStatus = (db) => { const { token, app_secret, ...c } = db.setting('whatsapp', {}); return { ...c, connected: Boolean(token && c.phone_id), has_token: Boolean(token), has_secret: Boolean(app_secret) }; };
export function saveWa({ db }, b) {
  const old = db.setting('whatsapp', {});
  const phone_id = str(b.phone_id, 'Phone number ID', { max: 30 });
  if (phone_id && !/^\d+$/.test(phone_id)) fail('Phone number ID is only digits');
  db.set('whatsapp', { phone_id, token: str(b.token, 'Access token', { max: 1000 }) || (phone_id ? old.token : ''), app_secret: str(b.app_secret, 'App secret', { max: 200 }) || (phone_id ? old.app_secret : ''), verify: old.verify ?? randomBytes(16).toString('hex'), version: /^v\d+\.\d$/.test(b.version) ? b.version : 'v26.0', lang: str(b.lang, 'Language', { max: 10 }) || 'en', auto: Boolean(b.auto), templates: Object.fromEntries(KINDS.map((k) => [k, str(b.templates?.[k], 'Template', { max: 200 })])) });
}

// Values in the order the approved WhatsApp template must use them
const PARAMS = { invoice: ['name', 'invoice', 'amount', 'balance', 'shop'], payment: ['name', 'amount', 'balance', 'shop'], reminder: ['name', 'amount', 'shop'], offer: ['name', 'offer', 'shop'], warranty: ['name', 'product', 'status', 'shop'] };
export function queue(db, customer, kind, vars) {
  if (!customer?.phone) fail(`${customer?.name ?? 'This customer'} has no mobile number`);
  if (kind === 'offer' && !customer.offers_ok) fail(`${customer.name} has not agreed to receive offers`);
  const cfg = shop(db), v = { name: customer.name, shop: cfg.name || 'our shop', ...vars };
  const text = cfg['tpl_' + kind].replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
  if (kind === 'reminder') db.run("DELETE FROM messages WHERE customer_id=? AND kind='reminder' AND status='ready'", customer.id); // the new one has the right amount
  return db.insert('messages', { customer_id: customer.id, kind, text, params: JSON.stringify(PARAMS[kind].map((k) => String(v[k]).replace(/\s+/g, ' ').trim() || '-')), status: 'ready', created_at: now() });
}

export function compose(db, b) {
  const kind = oneOf(b.kind, KINDS, 'Message type');
  if (kind === 'invoice') {
    const s = db.get('SELECT * FROM sales WHERE id=?', b.id ?? 0) ?? fail('Bill not found'), c = db.get('SELECT * FROM customers WHERE id=?', s.customer_id ?? 0) ?? fail('This bill has no customer');
    const paid = db.val("SELECT ifnull(sum(amount),0) FROM money WHERE ref_type='sale' AND ref_id=? AND void IS NULL", s.id);
    return queue(db, c, kind, { invoice: s.no, amount: rupees(s.total), paid: rupees(paid), balance: rupees(Math.max(0, customerBalance(db, c.id))) });
  }
  if (kind === 'warranty') {
    const r = db.get('SELECT c.customer_id, i.name, k.status, k.note FROM claims k JOIN sale_items i ON i.id=k.sale_item_id JOIN sales c ON c.id=i.sale_id WHERE k.id=?', b.id ?? 0) ?? fail('Claim not found');
    return queue(db, db.get('SELECT * FROM customers WHERE id=?', r.customer_id ?? 0) ?? fail('This bill has no customer'), kind, { product: r.name, status: r.note || r.status });
  }
  const c = db.get('SELECT * FROM customers WHERE id=?', b.customer_id ?? 0) ?? fail('Choose a customer'), balance = customerBalance(db, c.id);
  if (kind === 'reminder' && balance <= 0) fail(`${c.name} has nothing pending`);
  if (kind === 'offer') return queue(db, c, kind, { offer: str(b.offer, 'Offer', { required: true, max: 600 }) });
  const last = db.get('SELECT amount FROM money WHERE id=?', b.money_id ?? 0);
  return queue(db, c, kind, { amount: rupees(kind === 'payment' ? last?.amount ?? fail('Payment not found') : balance), balance: rupees(Math.max(0, balance)) });
}

const link = (m) => `https://wa.me/91${m.phone}?text=${encodeURIComponent(m.text)}`;
const GET = 'SELECT m.*, c.name, c.phone FROM messages m JOIN customers c ON c.id=m.customer_id';
export const listMessages = (db) => db.all(`${GET} ORDER BY m.status IN ('ready','failed') DESC, m.id DESC LIMIT 300`).map((m) => ({ ...m, link: link(m) }));

// With the official API connected the message goes out by itself; without it the person opens WhatsApp with the text filled in.
export async function send(db, id, { fetcher = fetch } = {}) {
  const m = db.get(`${GET} WHERE m.id=?`, id) ?? fail('Message not found', 404), c = api(db, m.kind);
  if (!['ready', 'opened', 'failed'].includes(m.status)) fail('This message was already sent');
  if (!c) { db.update('messages', id, { status: 'opened', sent_at: now() }); return { status: 'link', link: link(m) }; }
  const template = { name: c.templates[m.kind], language: { code: c.lang }, components: [{ type: 'body', parameters: JSON.parse(m.params).map((text) => ({ type: 'text', text })) }] };
  db.update('messages', id, { status: 'sending' });
  let error = '', wa_id = '';
  try {
    const r = await fetcher(`https://graph.facebook.com/${c.version}/${c.phone_id}/messages`, { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: `91${m.phone}`, type: 'template', template }), signal: AbortSignal.timeout(15000) });
    const reply = await r.json().catch(() => ({})); wa_id = reply.messages?.[0]?.id ?? '';
    if (!r.ok) error = reply.error?.message ?? `WhatsApp answered ${r.status}`;
  } catch { error = 'Could not reach WhatsApp. Check the internet connection.'; }
  db.update('messages', id, { status: error ? 'failed' : 'sent', error, wa_id, sent_at: error ? null : now() });
  return { status: error ? 'failed' : 'sent', error, link: link(m) };
}
// WhatsApp signs what it sends with the app secret, so nobody else can fake a delivery report or an opt-out
export function signed(secret, raw, header) {
  const good = Buffer.from('sha256=' + createHmac('sha256', secret).update(raw).digest('hex')), got = Buffer.from(String(header ?? ''));
  return good.length === got.length && timingSafeEqual(good, got);
}
const AFTER = { delivered: "('sent')", read: "('sent','delivered')", failed: "('sent')" }; // reports can arrive out of order
export function webhook(db, b) {
  db.tx(() => {
    for (const { value: v = {} } of (b.entry ?? []).flatMap((e) => e.changes ?? [])) {
      for (const s of v.statuses ?? []) if (AFTER[s.status]) db.run(`UPDATE messages SET status=?, error=? WHERE wa_id=? AND status IN ${AFTER[s.status]}`, s.status, s.status === 'failed' ? String(s.errors?.[0]?.error_data?.details ?? s.errors?.[0]?.title ?? 'WhatsApp could not deliver it') : '', String(s.id));
      const stop = [...(v.messages ?? []).filter((m) => /^\s*(stop|unsubscribe)\b/i.test(m.text?.body ?? m.button?.text ?? '')).map((m) => m.from), ...(v.user_preferences ?? []).filter((p) => p.value === 'stop').map((p) => p.wa_id)];
      for (const from of stop) db.run("UPDATE customers SET offers_ok=0 WHERE phone<>'' AND phone=?", String(from).replace(/^91(?=\d{10}$)/, ''));
    }
  });
}
// A message cut off by a restart may or may not have gone out, so a person decides
export const unstick = (db) => db.run("UPDATE messages SET status='failed', error='The app stopped while sending. Check WhatsApp before sending again.' WHERE status='sending'");

export function audience(db, q) {
  const people = db.all("SELECT id,name,phone FROM customers WHERE offers_ok=1 AND phone<>'' ORDER BY name");
  if (q.type === 'category') { const ids = new Set(db.all('SELECT DISTINCT s.customer_id id FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN products p ON p.id=i.product_id WHERE p.category_id=?', Number(q.category_id) || 0).map((r) => r.id)); return people.filter((p) => ids.has(p.id)); }
  if (q.type === 'group') { const ids = new Set(customerGroups(db).filter((c) => c.group === q.group).map((c) => c.id)); return people.filter((p) => ids.has(p.id)); }
  return people;
}
export function campaign({ db }, b) {
  const offer = str(b.offer, 'Offer', { required: true, max: 600 }), people = audience(db, b);
  if (!people.length) fail('No customer in this group has agreed to receive offers');
  return db.tx(() => ({ ids: people.map((p) => queue(db, db.get('SELECT * FROM customers WHERE id=?', p.id), 'offer', { offer })) }));
}

// Who needs a reminder today: overdue, or promised to pay by tomorrow, and not reminded recently
export function dueReminders(db, today = day()) {
  const gap = shop(db).reminder_gap_days;
  return receivables(db, today).filter((c) => c.phone && (c.promise ? c.promise.date <= addDays(today, 1) : c.overdue > 0)
    && !db.get("SELECT 1 FROM messages WHERE customer_id=? AND kind='reminder' AND substr(created_at,1,10)>?", c.id, addDays(today, -gap)));
}
export const queueReminders = (db) => db.tx(() => dueReminders(db).map((c) => queue(db, c, 'reminder', { amount: rupees(c.balance) })));
export async function sendMany(db, ids) { for (const id of ids) await send(db, id).catch((e) => console.error('WhatsApp', e.message)); }
export async function dailyReminders(db) {
  const ids = queueReminders(db);
  if (api(db, 'reminder')?.auto) await sendMany(db, ids);
  return ids.length;
}
