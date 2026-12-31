import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { fail, str, oneOf } from './util.js';

export const ROLES = {
  owner: { label: 'Owner / Super Admin', perms: ['*'] },
  manager: { label: 'Store Manager', perms: ['cost', 'products', 'stock', 'receive', 'purchases', 'sell', 'returns', 'credit', 'customers', 'collect', 'pay', 'expenses', 'finance', 'marketing', 'cctv', 'insights', 'claims', 'attendance'] },
  sales: { label: 'Sales Executive', perms: ['sell', 'customers', 'collect', 'claims'] },
  inventory: { label: 'Inventory Manager', perms: ['cost', 'products', 'stock', 'receive', 'purchases', 'cctv', 'insights'] },
  accountant: { label: 'Accountant', perms: ['cost', 'customers', 'collect', 'pay', 'expenses', 'finance', 'purchases', 'attendance', 'salary'] },
  warehouse: { label: 'Warehouse Staff', perms: ['stock', 'receive', 'cctv'] },
};
// perm can be a list: any one of them is enough
export const can = (user, perm) => !perm || ROLES[user.role].perms.some((p) => p === '*' || [perm].flat().includes(p));

const hash = (pw, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
const matches = (pw, stored) => timingSafeEqual(Buffer.from(hash(pw, stored.split(':')[0])), Buffer.from(stored));
const DUMMY = hash('no such user');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const password = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : fail('Password must be at least 8 characters');

export function saveUser(db, b, id) {
  const row = { name: str(b.name, 'Name', { required: true }), username: str(b.username, 'Username', { required: true, max: 40 }), role: oneOf(b.role, Object.keys(ROLES), 'Role'), active: b.active === false ? 0 : 1 };
  if (b.password || !id) row.pass = hash(password(b.password));
  if (db.get('SELECT 1 FROM users WHERE username=? AND id<>?', row.username, id ?? 0)) fail('That username is taken');
  return db.tx(() => {
    if (!id) return db.insert('users', row);
    db.update('users', id, row);
    if (!db.get("SELECT 1 FROM users WHERE role='owner' AND active=1")) fail('At least one active owner is needed');
    if (!row.active || row.pass) db.run('DELETE FROM sessions WHERE user_id=?', id);
    return id;
  });
}

export function changePassword(db, user, b) {
  if (!matches(String(b.old ?? '').slice(0, 200), db.val('SELECT pass FROM users WHERE id=?', user.id))) fail('The present password is wrong');
  setPassword(db, user.id, b.password);
}
export const setPassword = (db, id, pw) => db.tx(() => { db.update('users', id, { pass: hash(password(pw)), active: 1 }); db.run('DELETE FROM sessions WHERE user_id=?', id); });

const DAYS = 14 * 864e5;
export function startSession(db, userId) {
  const token = randomBytes(32).toString('hex');
  db.run('DELETE FROM sessions WHERE expires<?', Date.now());
  db.insert('sessions', { token: sha(token), user_id: userId, expires: Date.now() + DAYS });
  return token;
}
// shortcut: failed logins are counted in memory, so a restart clears them. Move to the database if more than one copy of the app ever runs.
const failures = new Map();
export function login(db, username, pw, ip = '') {
  const name = String(username ?? '').slice(0, 40), key = `${name.toLowerCase()} ${ip}`, f = failures.get(key);
  if (f && f.n >= 5 && Date.now() - f.at < 60e3) fail('Too many wrong passwords. Wait one minute and try again.', 429);
  const u = db.get('SELECT * FROM users WHERE username=? AND active=1', name);
  if (!matches(String(pw ?? '').slice(0, 200), u?.pass ?? DUMMY) || !u) {
    if (failures.size > 1000) failures.clear();
    failures.set(key, { n: (f && Date.now() - f.at < 60e3 ? f.n : 0) + 1, at: Date.now() });
    fail('Wrong username or password', 401);
  }
  failures.delete(key);
  return startSession(db, u.id);
}
export const sessionUser = (db, token) => token && db.get('SELECT u.id,u.name,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', sha(token), Date.now());
export const endSession = (db, token) => token && db.run('DELETE FROM sessions WHERE token=?', sha(token));
