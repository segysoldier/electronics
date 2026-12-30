import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { api, dmy, money, put, qty, shift, STATES, useLoad } from '../lib.js';
import { DataTable, Figures, FormDialog, Loading, Page, Panel, RowButton, useMe, useWhatsApp } from '../ui.jsx';

export const customerFields = (limits) => [
  { name: 'name', label: 'Name', required: true, focus: true }, { name: 'phone', label: 'Mobile number', type: 'tel', hint: 'Needed for udhaar and WhatsApp' }, { name: 'address', label: 'Address', wide: true },
  { name: 'gstin', label: 'GSTIN', hint: 'Only for business customers' }, { name: 'state', label: 'State', type: 'select', options: STATES },
  ...(limits ? [{ name: 'credit_limit', label: 'Udhaar limit', type: 'money', hint: 'The most this customer may owe' }, { name: 'opening', label: 'Old balance', type: 'money', hint: 'What they owed before using this app' }] : []),
  { name: 'offers_ok', label: 'Agrees to get offers on WhatsApp', type: 'check', wide: true }, { name: 'note', label: 'Note', wide: true },
];
const payFields = (me, extra = []) => [{ name: 'amount', label: 'Amount', type: 'money', required: true, focus: true }, { name: 'mode', label: 'By', type: 'select', required: true, value: 'cash', options: me.modes.map((m) => ({ value: m, label: m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1) })) }, { name: 'date', label: 'Date', type: 'date', required: true, value: me.today, max: me.today }, { name: 'reference', label: 'Reference number' }, ...extra];
export { payFields };

export function Customers({ id }) { return id ? <Customer id={id} /> : <List />; }
function List() {
  const me = useMe(), [tab, setTab] = useState(me.can('collect') ? 'due' : 'all'), { data: all, error, reload } = useLoad('/customers'), { data: due, reload: again } = useLoad(me.can('collect') ? '/udhaar' : null), [add, setAdd] = useState(false), whatsapp = useWhatsApp();
  const name = { key: 'name', label: 'Customer', grow: 2, width: 160, render: (r) => <Link href={`#/customers/${r.id}`}>{r.name}</Link> };
  const sum = (k) => (due ?? []).reduce((a, c) => a + (typeof k === 'number' ? c.age[k] : c[k]), 0);
  return <Page title="Customers & udhaar" actions={<Button label="New customer" variant="primary" onClick={() => setAdd(true)} />}>
    {due && <Figures items={[['Total udhaar', money(sum('balance')), { note: `${due.length} customers` }], ['Past due date', money(sum('overdue')), { tone: sum('overdue') ? 'owed' : '' }], ['Bills under 30 days', money(sum(0))], ['31 to 60 days', money(sum(1))], ['61 to 90 days', money(sum(2))], ['Over 90 days', money(sum(3)), { tone: sum(3) ? 'owed' : '' }]]} />}
    {due && <TabList value={tab} onChange={setTab} hasDivider><Tab value="due" label="Who owes money" /><Tab value="all" label="All customers" /></TabList>}
    <Panel>{tab === 'due' && due ? <DataTable key="due" rows={due} file="udhaar" empty="Nobody owes you money" columns={[name, { key: 'phone', label: 'Mobile' }, { key: 'balance', label: 'Owes', money: true }, { key: 'overdue', label: 'Overdue', money: true, render: (r) => <span className={`num ${r.overdue ? 'owed' : ''}`}>{money(r.overdue)}</span> }, { key: 'next_due', label: 'Due on', date: true },
        { key: 'promise', label: 'Promise', width: 150, text: (r) => r.promise ? dmy(r.promise.date) : '', render: (r) => r.promise ? <Badge variant={r.promise.status === 'broken' ? 'error' : 'info'} label={`${r.promise.status === 'broken' ? 'Missed ' : ''}${dmy(r.promise.date)}`} /> : '-' }, { key: 'last_paid', label: 'Last paid', date: true },
        { key: 'actions', label: '', width: 110, render: (r) => r.phone && <RowButton label="Remind" of={r.name} onClick={() => whatsapp({ kind: 'reminder', customer_id: r.id, me })} /> }]} />
      : all ? <DataTable key="all" rows={all} file="customers" empty="No customers yet" columns={[name, { key: 'phone', label: 'Mobile' }, { key: 'address', label: 'Address', grow: 2 }, { key: 'balance', label: 'Balance', money: true }, { key: 'credit_limit', label: 'Udhaar limit', money: true }, { key: 'last_sale', label: 'Last bought', date: true }]} /> : <Loading error={error} />}</Panel>
    {add && <FormDialog title="New customer" fields={customerFields(me.can('credit'))} onClose={() => setAdd(false)} onSubmit={async (f) => { await api('/customers', f); reload(); again(); }} />}
  </Page>;
}

export const LEDGER = (plus, minus) => [{ key: 'date', label: 'Date', date: true }, { key: 'type', label: 'What', width: 130 }, { key: 'no', label: 'Number', grow: 2, width: 160, render: (r) => r.type === 'Bill' ? <Link href={`#/bill/${r.ref}`}>{r.no}</Link> : r.no }, { key: 'plus', label: plus, money: true, render: (r) => <span className="num">{r.plus ? money(r.plus) : ''}</span> }, { key: 'minus', label: minus, money: true, render: (r) => <span className="num">{r.minus ? money(r.minus) : ''}</span> }, { key: 'balance', label: 'Balance', money: true }];

function Customer({ id }) {
  const me = useMe(), whatsapp = useWhatsApp(), { data: d, error, reload } = useLoad(`/customers/${id}/ledger`), [open, setOpen] = useState(''), [tab, setTab] = useState('ledger');
  if (!d) return <Page title="Customer"><Loading error={error} /></Page>;
  const c = d.party, close = () => setOpen('');
  return <Page title={c.name} note={[c.phone, c.address, c.gstin].filter(Boolean).join(', ')} actions={<><Button label="Edit" variant="ghost" onClick={() => setOpen('edit')} />{d.balance > 0 && c.phone && me.can('collect') && <Button label="Remind on WhatsApp" onClick={() => whatsapp({ kind: 'reminder', customer_id: c.id, me })} />}{me.can('collect') && d.balance > 0 && <Button label="Note a promise" onClick={() => setOpen('promise')} />}{me.can('collect') && <Button label="Receive payment" variant="primary" onClick={() => setOpen('pay')} />}</>}>
    <Figures items={[[d.balance < 0 ? 'Advance with you' : 'Owes you', money(Math.abs(d.balance)), { tone: d.balance > 0 ? 'owed' : 'good' }], ['Udhaar limit', money(c.credit_limit)], ['Unpaid bills', d.bills.length], ['Bought in total', money(d.entries.filter((e) => e.type === 'Bill').reduce((a, e) => a + e.plus, 0))]]} />
    <TabList value={tab} onChange={setTab} hasDivider><Tab value="ledger" label="Ledger" /><Tab value="items" label="What they bought" /><Tab value="promises" label="Promises" /></TabList>
    <Panel>
      {tab === 'ledger' && <DataTable rows={d.entries.map((e, i) => ({ ...e, key: i + 1 })).reverse()} columns={LEDGER('Bill', 'Paid / returned')} file={`ledger-${c.name}`} empty="No bills or payments yet" emptyNote={c.opening ? `Old balance: ${money(c.opening)}` : undefined} />}
      {tab === 'items' && <DataTable rows={d.items.map((e, i) => ({ ...e, key: i + 1 }))} columns={[{ key: 'date', label: 'Date', date: true }, { key: 'name', label: 'Product', grow: 3, width: 180 }, { key: 'qty', label: 'Quantity', num: true, render: (r) => <span className="num">{qty(r.qty, r.unit)}</span> }, { key: 'net', label: 'Amount', money: true }, { key: 'warranty_until', label: 'Warranty till', date: true }, { key: 'no', label: 'Bill', width: 150, render: (r) => <Link href={`#/bill/${r.sale_id}`}>{r.no}</Link> }]} />}
      {tab === 'promises' && <DataTable search={false} rows={d.promises} empty="No promises noted" columns={[{ key: 'date', label: 'Promised for', date: true }, { key: 'amount', label: 'Amount', money: true }, { key: 'status', label: 'Result', render: (r) => <Badge variant={{ kept: 'success', broken: 'error', waiting: 'info' }[r.status]} label={{ kept: 'Paid', broken: 'Missed', waiting: 'Waiting' }[r.status]} /> }, { key: 'note', label: 'Note', grow: 2 }]} />}
    </Panel>
    {open === 'edit' && <FormDialog title="Edit customer" row={{ ...c, offers_ok: Boolean(c.offers_ok) }} fields={customerFields(me.can('credit'))} onClose={close} onSubmit={async (f) => { await put(`/customers/${c.id}`, f); reload(); }} />}
    {open === 'pay' && <FormDialog title="Receive payment" subtitle={`${c.name} owes ${money(Math.max(0, d.balance))}`} row={{ amount: Math.max(0, d.balance) }} fields={payFields(me, c.phone ? [{ name: 'tell', label: 'Send a WhatsApp receipt', type: 'check', value: me.whatsapp }] : [])} submit="Save payment" onClose={close} onSubmit={async (f) => { const r = await api('/customer-payments', { ...f, customer_id: c.id }); reload(); if (f.tell) whatsapp({ kind: 'payment', customer_id: c.id, money_id: r.id, me }); }} />}
    {open === 'promise' && <FormDialog title="Promised payment" row={{ amount: d.balance }} fields={[{ name: 'amount', label: 'Amount', type: 'money', required: true }, { name: 'date', label: 'Will pay on', type: 'date', required: true, value: shift(me.today, 7), min: me.today }, { name: 'note', label: 'Note', wide: true }]} onClose={close} onSubmit={async (f) => { await api('/promises', { ...f, customer_id: c.id }); reload(); }} />}
  </Page>;
}
