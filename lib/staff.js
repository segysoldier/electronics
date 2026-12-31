// People who work in the shop, with or without a sign-in: attendance, salary, advances and commission on sales.
import { fail, str, int, num, oneOf, date, day, now, phone, addDays, addMonths, daysBetween, rupees, changes } from './util.js';
import { openDay } from './db.js';
import { addMoney, base } from './money.js';

// A day off with pay is 'leave' or 'off'. A day nobody marked counts as worked, and the salary screen says how many there are.
export const MARKS = ['present', 'half', 'leave', 'off', 'absent'];
const month = (v) => { const s = String(v ?? day().slice(0, 7)); date(`${s}-01`, 'Month'); return s; };
const ends = (m) => [`${m}-01`, addDays(addMonths(`${m}-01`, 1), -1)];
const person = (db, id) => db.get('SELECT * FROM staff WHERE id=?', id ?? 0) ?? fail('Staff member not found', 404);
const worksOn = (s, d) => s.joined <= d && (!s.left_on || s.left_on >= d);
const toRupee = (paise) => Math.round(paise / 100) * 100;

export function saveStaff({ db }, b, id) {
  const row = { name: str(b.name, 'Name', { required: true }), job: str(b.job, 'Work'), phone: phone(b.phone), joined: date(b.joined, 'Joined on'), left_on: date(b.left_on, 'Last day', null), user_id: b.user_id ? Number(b.user_id) : null,
    salary: int(b.salary, 'Monthly salary', { max: 1e10 }), commission_pct: num(b.commission_pct, 'Commission', { max: 100 }), opening: int(b.opening, 'Advance already given', { max: 1e10 }) };
  if (row.left_on && row.left_on < row.joined) fail('Last day is before the joining day');
  if (row.user_id && !db.get('SELECT 1 FROM users WHERE id=?', row.user_id)) fail('That sign-in was not found');
  const twin = row.user_id && db.get('SELECT name FROM staff WHERE user_id=? AND id<>?', row.user_id, id ?? 0);
  if (twin) fail(`That sign-in already belongs to ${twin.name}`);
  const old = id ? person(db, id) : null;
  if (old) db.update('staff', id, row); else id = db.insert('staff', { ...row, created_at: now() });
  return { id, note: changes(old, row, { salary: ['salary', rupees], commission_pct: ['commission %'], opening: ['old advance', rupees], left_on: ['last day'] }) };
}

// What the shop still has to pay; below zero it is an advance they have taken
const BALANCE = `ifnull((SELECT sum(total) FROM payslips WHERE staff_id=s.id AND void IS NULL),0) - s.opening
  - ifnull((SELECT sum(CASE dir WHEN 'out' THEN amount ELSE -amount END) FROM money WHERE kind='staff' AND party_id=s.id AND void IS NULL),0)`;
export const staffBalance = (db, id) => db.val(`SELECT ${BALANCE} FROM staff s WHERE id=?`, id);
export const listStaff = (db) => db.all(`SELECT s.*, u.username, ${BALANCE} balance FROM staff s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.left_on IS NOT NULL, s.name`);

// Once a salary is made its month is fixed, so attendance and bills under it cannot change without cancelling it first
export function openMonth(db, staffId, d) {
  const p = db.get('SELECT p.no, s.name FROM payslips p JOIN staff s ON s.id=p.staff_id WHERE p.staff_id=? AND p.month=? AND p.void IS NULL', staffId, d.slice(0, 7));
  if (p) fail(`The salary of ${p.name} for this month is already made (${p.no}). Cancel it first.`);
}
export function attendance(db, q) {
  const m = month(q.month), [from, to] = ends(m);
  return { month: m, from, to, staff: db.all('SELECT id,name,job,joined,left_on FROM staff WHERE joined<=? AND (left_on IS NULL OR left_on>=?) ORDER BY name', to, from), marks: db.all('SELECT staff_id, date, status FROM attendance WHERE date BETWEEN ? AND ?', from, to) };
}
export function mark(ctx, b) {
  const { db } = ctx, d = date(b.date); if (d > day()) fail('Attendance cannot be marked for a future day');
  if (!Array.isArray(b.marks) || !b.marks.length || b.marks.length > 500) fail('Choose who to mark');
  db.tx(() => {
    for (const x of b.marks) {
      const s = person(db, x.staff_id); if (!worksOn(s, d)) fail(`${s.name} was not working here on that day`);
      openMonth(db, s.id, d);
      if (x.status) db.run('INSERT INTO attendance VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET status=excluded.status, user_id=excluded.user_id', s.id, d, oneOf(x.status, MARKS, 'Attendance'), ctx.user.id);
      else db.run('DELETE FROM attendance WHERE staff_id=? AND date=?', s.id, d);
    }
  });
  return { note: `${b.marks.length === 1 ? `${person(db, b.marks[0].staff_id).name}: ${b.marks[0].status || 'cleared'}` : `${b.marks.length} people`}, ${d}` };
}

// Bills belong to the person chosen on them, or to whoever's sign-in made them. Returns count in the month the goods came back.
export const sellerOn = (db, userId, d) => db.val('SELECT id FROM staff WHERE user_id=? AND joined<=? AND (left_on IS NULL OR left_on>=?)', userId, d, d) ?? null;
export const sellers = (db) => db.all('SELECT id, name, user_id FROM staff WHERE joined<=?1 AND (left_on IS NULL OR left_on>=?1) ORDER BY name', day());
export function pickSeller(db, id, d) {
  const s = person(db, id); if (!worksOn(s, d)) fail(`${s.name} was not working here on the day of the bill`);
  openMonth(db, s.id, d); return s.id;
}
export function changeSeller({ db }, saleId, staffId) {
  const s = db.get('SELECT * FROM sales WHERE id=?', saleId) ?? fail('Bill not found', 404), old = s.staff_id ?? sellerOn(db, s.user_id, s.date), to = pickSeller(db, staffId, s.date);
  if (old) openMonth(db, old, s.date);
  // Goods brought back later are taken from the seller's commission in that later month
  for (const r of db.all("SELECT DISTINCT substr(date,1,7) m FROM returns WHERE kind='sale' AND ref_id=?", s.id)) { openMonth(db, to, r.m); if (old) openMonth(db, old, r.m); }
  db.update('sales', s.id, { staff_id: to });
  return { id: s.id, note: `${s.no} to ${person(db, to).name}` };
}
const sold = (db, s, from, to) => db.val(`SELECT ifnull(sum(taxable),0) FROM (SELECT staff_id, user_id, taxable FROM sales WHERE date BETWEEN ? AND ?
  UNION ALL SELECT s.staff_id, s.user_id, -r.taxable FROM returns r JOIN sales s ON s.id=r.ref_id WHERE r.kind='sale' AND r.date BETWEEN ? AND ?) WHERE staff_id=? OR (staff_id IS NULL AND user_id=?)`, from, to, from, to, s.id, s.user_id);

function workOut(db, s, m) {
  const [first, last] = ends(m), from = s.joined > first ? s.joined : first, to = s.left_on && s.left_on < last ? s.left_on : last;
  if (from > to) return null;
  const days = Number(last.slice(8)), here = daysBetween(from, to) + 1, n = Object.fromEntries(db.all('SELECT status, count(*) n FROM attendance WHERE staff_id=? AND date BETWEEN ? AND ? GROUP BY status', s.id, from, to).map((r) => [r.status, r.n]));
  const seen = day() < to ? daysBetween(from, day()) + 1 : here, marked = Object.values(n).reduce((a, x) => a + x, 0), paid_days = here - (n.absent ?? 0) - (n.half ?? 0) / 2, sales = sold(db, s, first, last);
  return { days, paid_days, absent: n.absent ?? 0, half: n.half ?? 0, unmarked: Math.max(0, seen - marked), salary: s.salary, basic: toRupee((s.salary * paid_days) / days), sales, commission_pct: s.commission_pct, commission: toRupee((sales * s.commission_pct) / 100), date: to, ready: to < day() };
}
export function salaries(db, q) {
  const m = month(q.month), slips = new Map(db.all('SELECT * FROM payslips WHERE month=? AND void IS NULL', m).map((p) => [p.staff_id, p]));
  return { month: m, rows: listStaff(db).map((s) => {
    const p = slips.get(s.id), w = p ?? workOut(db, s, m); if (!w) return null;
    return { bonus: 0, deduction: 0, total: w.basic + w.commission, ...w, id: s.id, name: s.name, job: s.job, balance: s.balance, slip_id: p?.id ?? null, no: p?.no };
  }).filter(Boolean) };
}
export function makeSalary(ctx, b) {
  const { db } = ctx, m = month(b.month), s = person(db, b.staff_id);
  return db.tx(() => {
    const w = workOut(db, s, m) ?? fail(`${s.name} was not working here in that month`);
    if (!w.ready) fail('Salary can be made after the month is over. Until then, give an advance.');
    openMonth(db, s.id, w.date);
    const bonus = int(b.bonus, 'Bonus'), deduction = int(b.deduction, 'Deduction'), earned = w.basic + w.commission + bonus;
    if (deduction > Math.max(0, earned)) fail('The deduction is more than the pay');
    const { absent, half, unmarked, ready, date: on, ...row } = w;
    const no = db.nextNo('SAL', on), id = db.insert('payslips', { ...row, no, staff_id: s.id, month: m, date: on, bonus, deduction, total: earned - deduction, note: str(b.note, 'Note', { required: bonus + deduction > 0 }), user_id: ctx.user.id, created_at: now() });
    return { id, total: earned - deduction, note: `${s.name}, ${m}, ${rupees(earned - deduction)}` };
  });
}
// Everyone whose month is over and who has no salary yet
export const makeAll = (ctx, b) => ctx.db.tx(() => { const rows = salaries(ctx.db, b).rows.filter((r) => r.ready && !r.slip_id); for (const r of rows) makeSalary(ctx, { staff_id: r.id, month: b.month }); return { count: rows.length, note: `${rows.length} people, ${month(b.month)}` }; });
export function voidSalary({ db }, id, reason) {
  const p = db.get('SELECT * FROM payslips WHERE id=? AND void IS NULL', id) ?? fail('Salary not found or already cancelled');
  openDay(db, p.date); db.update('payslips', id, { void: str(reason, 'Reason', { required: true }) });
  return { note: p.no };
}
export function payslip(db, id) {
  const p = db.get('SELECT * FROM payslips WHERE id=?', id) ?? fail('Salary not found', 404), s = person(db, p.staff_id);
  return { slip: p, person: { id: s.id, name: s.name, job: s.job, phone: s.phone }, marks: Object.fromEntries(db.all('SELECT status, count(*) n FROM attendance WHERE staff_id=? AND substr(date,1,7)=? GROUP BY status', s.id, p.month).map((r) => [r.status, r.n])), balance: staffBalance(db, s.id) };
}
export function payStaff(ctx, b) {
  const { db } = ctx, s = person(db, b.staff_id), row = base(b);
  if (row.date < s.joined) fail(`${s.name} had not joined on that day`);
  return db.tx(() => ({ ...addMoney(ctx, { ...row, dir: b.back ? 'in' : 'out', kind: 'staff', party_id: s.id }), balance: staffBalance(db, s.id), note: `${s.name}, ${rupees(row.amount)}${b.back ? ' given back' : ''}` }));
}
export function staffLedger(db, id) {
  const s = person(db, id), rows = [
    ...db.all("SELECT id slip_id, 'Salary '||month type, no, date, created_at, total plus, 0 minus, note FROM payslips WHERE staff_id=? AND void IS NULL", id),
    ...db.all("SELECT id money_id, CASE dir WHEN 'out' THEN 'Paid' ELSE 'Given back' END||' · '||mode type, no, date, created_at, CASE dir WHEN 'in' THEN amount ELSE 0 END plus, CASE dir WHEN 'out' THEN amount ELSE 0 END minus, note FROM money WHERE kind='staff' AND party_id=? AND void IS NULL", id),
  ].sort((a, b) => a.date.localeCompare(b.date) || b.plus - a.plus || a.created_at.localeCompare(b.created_at));
  let bal = -s.opening;
  return { person: s, entries: rows.map((r) => ({ ...r, balance: (bal += r.plus - r.minus) })), balance: bal };
}
