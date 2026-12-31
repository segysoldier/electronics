import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Link } from '@astryxdesign/core/Link';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { VStack } from '@astryxdesign/core/VStack';
import { api, dmy, money, put, qty, shift, useLoad, whole, words } from '../lib.js';
import { DataTable, Figures, FormDialog, Loading, Page, Panel, RowButton, useAction, useMe } from '../ui.jsx';
import { payFields } from './customers.jsx';

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const inWords = (m) => `${NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const MARKS = [['present', 'Present', 'P'], ['half', 'Half day', '½'], ['leave', 'Paid leave', 'L'], ['off', 'Day off', 'O'], ['absent', 'Absent', 'A']];
const owes = (b) => <span className={`num ${b < 0 ? 'owed' : ''}`}>{b < 0 ? `${money(-b)} advance` : money(b)}</span>;
const PayDialog = ({ me, person, amount, back, onClose, onDone }) => <FormDialog title={back ? `${person.name} gives money back` : `Pay ${person.name}`} subtitle={person.balance > 0 ? `${money(person.balance)} is due` : person.balance < 0 ? `Has an advance of ${money(-person.balance)}` : 'Nothing is due, so this is an advance'} row={{ amount }} fields={payFields(me, [{ name: 'note', label: 'Note', wide: true }])} submit="Save payment" onClose={onClose} onSubmit={async (f) => { await api('/staff-payments', { ...f, staff_id: person.id, back }); onDone(); }} />;

export function Staff({ id }) { return id ? <Person id={id} /> : <Tabs />; }
function Tabs() {
  const me = useMe(), [tab, setTab] = useState('days'), View = { days: Attendance, pay: Salary, people: People }[tab];
  return <Page title="Staff" note={me.can('salary') ? undefined : 'Mark who came to work today'}>
    {me.can('salary') && <TabList value={tab} onChange={setTab} hasDivider><Tab value="days" label="Attendance" /><Tab value="pay" label="Salary" /><Tab value="people" label="People" /></TabList>}
    <View me={me} />
  </Page>;
}

function Attendance({ me }) {
  const [on, setOn] = useState(me.today), run = useAction(), { data: d, error, reload } = useLoad(`/attendance?month=${on.slice(0, 7)}`);
  if (!d) return <Loading error={error} />;
  const at = (id, date) => d.marks.find((m) => m.staff_id === id && m.date === date)?.status ?? '', here = d.staff.filter((s) => s.joined <= on && (!s.left_on || s.left_on >= on)), left = here.filter((s) => !at(s.id, on));
  const save = async (marks) => { await run(() => api('/attendance', { date: on, marks })); reload(); }, days = Array.from({ length: Number(d.to.slice(8)) }, (_, i) => `${d.month}-${String(i + 1).padStart(2, '0')}`);
  return <>
    <Panel title={on === me.today ? 'Today' : dmy(on)} actions={<div className="toolbar"><DateInput label="Day" isLabelHidden value={on} max={me.today} onChange={(v) => v && setOn(v)} />{left.length > 0 && <Button variant="primary" label={left.length === here.length ? 'Everyone is present' : 'The rest are present'} onClick={() => save(left.map((s) => ({ staff_id: s.id, status: 'present' })))} />}</div>}>
      {!here.length ? <EmptyState isCompact title="No staff yet" description={me.can('users') ? 'Add them under People.' : 'The owner can add them under Staff, People.'} /> : <ul className="linklist marks">{here.map((s) => <li key={s.id}><div><b>{s.name}</b><div className="muted">{s.job}</div></div>
        <SegmentedControl label={`Attendance of ${s.name}`} size="sm" value={at(s.id, on)} onChange={(status) => save([{ staff_id: s.id, status }])}>{MARKS.map(([v, label]) => <SegmentedControlItem key={v} value={v} label={label} />)}</SegmentedControl></li>)}</ul>}
    </Panel>
    {d.staff.length > 0 && <Panel title={inWords(d.month)}><VStack gap={3}>
      <div className="days" tabIndex={0} role="region" aria-label={`Attendance in ${inWords(d.month)}`}><table><thead><tr><th scope="col">Name</th>{days.map((x) => <th scope="col" key={x}>{x <= me.today ? <button type="button" aria-label={`Open ${dmy(x)}`} aria-pressed={x === on} onClick={() => { setOn(x); document.querySelector('.page')?.scrollIntoView(); }}>{Number(x.slice(8))}</button> : Number(x.slice(8))}</th>)}</tr></thead>
        <tbody>{d.staff.map((s) => <tr key={s.id}><th scope="row">{s.name}</th>{days.map((x) => { const m = MARKS.find(([v]) => v === at(s.id, x)); return <td key={x} className={m?.[0]} aria-label={m?.[1]}>{m?.[2] ?? ''}</td>; })}</tr>)}</tbody></table></div>
      <div className="muted">P present, ½ half day, L paid leave, O day off, A absent. Only half days and absent days are cut from salary. An empty day counts as worked.</div>
    </VStack></Panel>}
  </>;
}

function Salary({ me }) {
  const first = me.today.slice(0, 8) + '01', months = [first]; while (months.length < 13) months.push(shift(months.at(-1), -1).slice(0, 8) + '01');
  const [month, setMonth] = useState(months[1].slice(0, 7)), [open, setOpen] = useState(null), run = useAction(), { data: d, error, reload } = useLoad(`/salary?month=${month}`), again = () => { setOpen(null); reload(); };
  if (!d) return <Loading error={error} />;
  const rows = d.rows, waiting = rows.filter((r) => r.ready && !r.slip_id), sum = (f) => rows.reduce((a, r) => a + f(r), 0), unmarked = waiting.filter((r) => r.unmarked);
  return <>
    <div className="toolbar"><Selector label="Month" width={200} value={month} onChange={setMonth} options={months.map((m) => ({ value: m.slice(0, 7), label: inWords(m) }))} />{waiting.length > 0 && <Button variant="primary" label={`Make ${waiting.length === 1 ? 'the salary' : `all ${waiting.length} salaries`}`} onClick={async () => { await run(() => api('/salary/all', { month }), (r) => `Salaries made: ${r.count}`); reload(); }} />}</div>
    {month === first.slice(0, 7) && rows.length > 0 && <Banner status="info" title={`${inWords(month)} is not over yet`} description="These are the figures so far, with full pay for the days still to come. Salaries can be made from the 1st of next month. Give an advance until then." />}
    {unmarked.length > 0 && <Banner status="warning" title="Some days have no attendance and count as worked" description={unmarked.map((r) => `${r.name}: ${r.unmarked} ${r.unmarked === 1 ? 'day' : 'days'}`).join(', ')} />}
    <Figures items={[['Total for the month', money(sum((r) => r.total))], ['Of that, commission', money(sum((r) => r.commission))], ['Still to pay today', money(sum((r) => Math.max(0, r.balance))), { tone: sum((r) => Math.max(0, r.balance)) ? 'owed' : '' }], ['Advances taken', money(sum((r) => Math.max(0, -r.balance)))]]} />
    <Panel><DataTable rows={rows} search={false} file={`salary-${month}`} empty="Nobody worked here in this month" emptyNote="Add staff under People." columns={[
      { key: 'name', label: 'Name', grow: 2, width: 140, render: (r) => <Link href={`#/staff/${r.id}`}>{r.name}</Link> }, { key: 'paid_days', label: 'Days paid', num: true, width: 90, text: (r) => r.paid_days, render: (r) => <span className="num">{qty(r.paid_days)} of {r.days}</span> }, { key: 'basic', label: 'Salary', money: true },
      { key: 'sales', label: 'Their sales', money: true, width: 110, render: (r) => <span className="num">{r.sales ? whole(r.sales) : '-'}</span> }, { key: 'commission', label: 'Commission', money: true, width: 115, render: (r) => <span className="num">{r.commission_pct ? `${money(r.commission)} (${r.commission_pct}%)` : '-'}</span> }, { key: 'extra', label: 'Bonus or cut', num: true, width: 105, text: (r) => (r.bonus - r.deduction) / 100, render: (r) => <span className="num">{r.bonus - r.deduction ? money(r.bonus - r.deduction) : '-'}</span> },
      { key: 'total', label: 'Total', money: true, render: (r) => <b className="num">{money(r.total)}</b> }, { key: 'balance', label: 'Due now', money: true, width: 130, render: (r) => owes(r.balance) },
      { key: 'actions', label: '', width: 200, render: (r) => <div className="toolbar">{r.slip_id ? <RowButton label="Salary slip" of={r.name} href={`#/payslip/${r.slip_id}`} /> : r.ready && <RowButton label="Make" of={`salary of ${r.name}`} onClick={() => setOpen({ make: r })} />}{(r.balance > 0 || !(r.ready || r.slip_id)) && <RowButton label={r.balance > 0 ? 'Pay' : 'Advance'} of={r.name} onClick={() => setOpen({ pay: r })} />}</div> },
    ]} /></Panel>
    {open?.make && <FormDialog title={`Salary of ${open.make.name}, ${inWords(month)}`} subtitle={`${money(open.make.basic)} for ${qty(open.make.paid_days)} of ${open.make.days} days${open.make.commission ? `, ${money(open.make.commission)} commission` : ''}`} submit="Make salary" fields={[{ name: 'bonus', label: 'Bonus or overtime', type: 'money' }, { name: 'deduction', label: 'Cut', type: 'money', hint: 'Not for advances. Those are taken off by themselves.' }, { name: 'note', label: 'Reason for the bonus or cut', wide: true }]} onClose={() => setOpen(null)} onSubmit={async (f) => { await api('/salary', { ...f, staff_id: open.make.id, month }); reload(); }} />}
    {open?.pay && <PayDialog me={me} person={open.pay} amount={Math.max(0, open.pay.balance)} onClose={() => setOpen(null)} onDone={again} />}
  </>;
}

const personFields = (me, users) => [{ name: 'name', label: 'Name', required: true, focus: true }, { name: 'job', label: 'Work', placeholder: 'Like counter sales or delivery' }, { name: 'phone', label: 'Mobile', type: 'tel' }, { name: 'joined', label: 'Joined on', type: 'date', required: true, value: me.today }, { name: 'salary', label: 'Monthly salary', type: 'money' }, { name: 'commission_pct', label: 'Commission on their sales (%)', type: 'number', hint: 'On the price before GST, less returns' },
  { name: 'user_id', label: 'Their sign-in', type: 'select', options: users.map((u) => ({ value: String(u.id), label: `${u.name} (${u.username})` })), hint: 'Bills made with it count as their sales' }, { name: 'opening', label: 'Advance they already had', type: 'money', hint: 'From before you used this app' }, { name: 'left_on', label: 'Last day', type: 'date', hint: 'Only when they leave' }];
function EditPerson({ me, row, onClose, onDone }) {
  const { data: users, error } = useLoad('/users'); if (!users) return error ? <Banner status="error" title={error} /> : null;
  return <FormDialog title={row ? `Edit ${row.name}` : 'Add person'} row={row && { ...row, user_id: row.user_id ? String(row.user_id) : '' }} fields={personFields(me, users)} onClose={onClose} onSubmit={async (f) => { row ? await put(`/staff/${row.id}`, f) : await api('/staff', f); onDone(); }} />;
}
function People({ me }) {
  const { data, error, reload } = useLoad('/staff'), [add, setAdd] = useState(false); if (!data) return <Loading error={error} />;
  return <Panel title="People" actions={me.can('users') && <Button variant="primary" label="Add person" onClick={() => setAdd(true)} />}>
    <DataTable rows={data} search={data.length > 10} empty="No staff yet" emptyNote={me.can('users') ? 'Add everyone who works here, also those who never use the computer.' : 'The owner can add them.'} columns={[{ key: 'name', label: 'Name', grow: 2, render: (s) => <Link href={`#/staff/${s.id}`}>{s.name}</Link> }, { key: 'job', label: 'Work', grow: 2 }, { key: 'salary', label: 'Monthly salary', money: true, width: 125 }, { key: 'commission_pct', label: 'Commission', width: 100, render: (s) => s.commission_pct ? `${s.commission_pct}%` : '-' }, { key: 'username', label: 'Sign-in' }, { key: 'balance', label: 'Due now', money: true, width: 130, render: (s) => owes(s.balance) }, { key: 'left_on', label: 'Status', width: 130, render: (s) => s.left_on ? <Badge variant="neutral" label={`Left ${dmy(s.left_on)}`} /> : <Badge variant="success" label="Working" /> }]} />
    {add && <EditPerson me={me} onClose={() => setAdd(false)} onDone={reload} />}
  </Panel>;
}
function Person({ id }) {
  const me = useMe(), { data: d, error, reload } = useLoad(`/staff/${id}/ledger`), [open, setOpen] = useState(''), close = () => setOpen('');
  if (!d) return <Page title="Staff"><Loading error={error} /></Page>;
  const s = { ...d.person, balance: d.balance };
  return <Page title={s.name} note={[s.job, s.phone, `joined ${dmy(s.joined)}`, s.left_on && `left ${dmy(s.left_on)}`].filter(Boolean).join(', ')} actions={<><Button label="All staff" variant="ghost" href="#/staff" />{me.can('users') && <Button label="Edit" onClick={() => setOpen('edit')} />}{s.balance < 0 && <Button label="Money given back" onClick={() => setOpen('back')} />}<Button variant="primary" label={s.balance > 0 ? 'Pay' : 'Give advance'} onClick={() => setOpen('pay')} /></>}>
    <Figures items={[[s.balance < 0 ? 'Advance taken' : 'Due now', money(Math.abs(s.balance)), { tone: s.balance ? 'owed' : 'good' }], ['Monthly salary', money(s.salary)], ['Commission', s.commission_pct ? `${s.commission_pct}%` : 'None']]} />
    <Panel title="Salary and payments"><DataTable rows={d.entries.map((e, i) => ({ ...e, key: i + 1 })).reverse()} file={`staff-${s.name}`} empty="No salary or payment yet" emptyNote={s.opening ? `Old advance: ${money(s.opening)}` : undefined} columns={[{ key: 'date', label: 'Date', date: true }, { key: 'type', label: 'What', grow: 2, width: 140, text: (e) => e.type, render: (e) => e.type.startsWith('Salary') ? `Salary, ${inWords(e.type.slice(7))}` : e.type.replace('upi', 'UPI') }, { key: 'no', label: 'Number', width: 150, render: (e) => e.slip_id ? <Link href={`#/payslip/${e.slip_id}`}>{e.no}</Link> : e.no }, { key: 'note', label: 'Note', grow: 2 }, { key: 'plus', label: 'Earned', money: true, render: (e) => <span className="num">{e.plus ? money(e.plus) : '-'}</span> }, { key: 'minus', label: 'Paid', money: true, render: (e) => <span className="num">{e.minus ? money(e.minus) : '-'}</span> }, { key: 'balance', label: 'Balance', money: true, width: 130, render: (e) => owes(e.balance) }]} /></Panel>
    {open === 'edit' && <EditPerson me={me} row={s} onClose={close} onDone={reload} />}
    {(open === 'pay' || open === 'back') && <PayDialog me={me} person={s} back={open === 'back'} amount={open === 'back' ? -s.balance : Math.max(0, s.balance)} onClose={close} onDone={reload} />}
  </Page>;
}

export function Payslip({ id }) {
  const { data: d, error, reload } = useLoad(`/salary/${id}`), [cancel, setCancel] = useState(false);
  if (!d) return <Page title="Salary slip"><Loading error={error} /></Page>;
  const { slip: p, person: s, shop, marks } = d, row = (l, v) => <tr key={l}><td>{l}</td><td className="r">{money(v, 2)}</td></tr>;
  return <Page title={p.no} note={`${s.name}, ${inWords(p.month)}`} actions={<><Button label={s.name} variant="ghost" href={`#/staff/${s.id}`} />{!p.void && <Button label="Cancel this salary" onClick={() => setCancel(true)} />}<Button label="Print" variant="primary" onClick={() => print()} /></>}>
    {p.void && <Banner status="warning" title="This salary was cancelled" description={p.void} />}
    <article className="paper">
      <div className="two"><div><h1>{shop.name}</h1><p>{shop.address}</p></div><div><p><b>SALARY SLIP{p.void ? ' (CANCELLED)' : ''}</b></p><p>No: {p.no}</p><p>Month: {inWords(p.month)}</p></div></div>
      <p style={{ marginTop: 12 }}><b>{s.name}</b>{s.job && `, ${s.job}`}</p>
      <p>Paid for {qty(p.paid_days)} of {p.days} days{MARKS.filter(([v]) => marks[v]).map(([v, label]) => `, ${label.toLowerCase()} ${marks[v]}`).join('')}</p>
      <table><thead><tr><th>Pay</th><th className="r">Amount</th></tr></thead><tbody>{row(`Salary (${money(p.salary)} a month)`, p.basic)}{p.commission !== 0 && row(`Commission, ${p.commission_pct}% of sales of ${money(p.sales)} before GST`, p.commission)}{p.bonus > 0 && row(`Bonus: ${p.note}`, p.bonus)}{p.deduction > 0 && row(`Cut: ${p.note}`, -p.deduction)}</tbody></table>
      <div className="two"><p>{p.total > 0 && words(p.total)}</p><div style={{ minWidth: 230 }}><div className="sum" style={{ fontWeight: 700, fontSize: 16, borderTop: '1px solid #111' }}><span>Total earned</span><span className="num">{money(p.total, 2)}</span></div><div className="sum"><span>{d.balance < 0 ? 'Advance left today' : 'Still to be paid today'}</span><span className="num">{money(Math.abs(d.balance), 2)}</span></div></div></div>
      <div className="two" style={{ marginTop: 40 }}><span>Received by {s.name}</span><span>For {shop.name}</span></div>
    </article>
    {cancel && <FormDialog title={`Cancel ${p.no}?`} subtitle="Payments already given stay as an advance. You can correct the attendance and make the salary again." submit="Cancel this salary" fields={[{ name: 'reason', label: 'Reason', required: true, wide: true, focus: true }]} onClose={() => setCancel(false)} onSubmit={async (f) => { await api(`/salary/${p.id}/void`, f); reload(); }} />}
  </Page>;
}
