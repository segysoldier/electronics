import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { api, dmy, money, paise, pname, put, qty, rupee, STATES, useLoad } from '../lib.js';
import { DataTable, Figures, FormDialog, Loading, Modal, Page, Panel, ProductPick, useAction, useMe } from '../ui.jsx';
import { LEDGER, payFields } from './customers.jsx';
import { ReturnGoods } from './bills.jsx';

const STATUS = { ordered: ['info', 'On order'], received: ['success', 'Received'], cancelled: ['neutral', 'Cancelled'] };
const split = (s) => (s ?? '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
const upi = (m) => m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1);

export function Purchases({ q }) {
  const me = useMe(), { data, error, reload } = useLoad('/purchases'), { data: suppliers } = useLoad('/suppliers'), [open, setOpen] = useState(q.new ? 'new' : null);
  return <Page title="Purchases" actions={me.can('purchases') && <Button variant="primary" label="New purchase" onClick={() => setOpen('new')} />}>
    <Panel>{data ? <DataTable rows={data} file="purchases" empty="No purchases yet" emptyNote="Enter a supplier bill to add stock." columns={[{ key: 'no', label: 'Number', width: 150, render: (r) => <Link href="#/purchases" onClick={(e) => { e.preventDefault(); setOpen(r.id); }}>{r.no}</Link> }, { key: 'date', label: 'Date', date: true }, { key: 'supplier', label: 'Supplier', grow: 2 }, { key: 'supplier_invoice', label: 'Supplier bill' }, { key: 'items', label: 'Items', num: true, width: 70 }, { key: 'status', label: 'Status', render: (r) => <Badge variant={STATUS[r.status][0]} label={STATUS[r.status][1]} /> }, { key: 'total', label: 'Total', money: true, hidden: !me.can('cost') }]} /> : <Loading error={error} />}</Panel>
    {open === 'new' && suppliers && <NewPurchase suppliers={suppliers} onClose={() => setOpen(null)} onDone={reload} />}
    {typeof open === 'number' && <Purchase id={open} onClose={() => setOpen(null)} onDone={reload} />}
  </Page>;
}

function NewPurchase({ suppliers, onClose, onDone }) {
  const me = useMe(), [lines, setLines] = useState([]), set = (i, x) => setLines(lines.map((l, k) => k === i ? { ...l, ...x } : l));
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (paise(l.cost) || 0) * (1 + (Number(l.gst) || 0) / 100), 0);
  const fields = [{ name: 'supplier_id', label: 'Supplier', type: 'select', required: true, options: suppliers.map((s) => ({ value: String(s.id), label: s.name })), hint: suppliers.length ? undefined : 'Add a supplier first, on the Suppliers page' }, { name: 'supplier_invoice', label: 'Supplier bill number' }, { name: 'date', label: 'Date', type: 'date', required: true, value: me.today, max: me.today }, { name: 'kind', label: 'Goods', type: 'select', required: true, value: 'received', options: [{ value: 'received', label: 'Already arrived, add to stock' }, { value: 'ordered', label: 'Only ordered, not arrived' }] },
    ...(me.can('pay') ? [{ name: 'paid', label: 'Paid now', type: 'money', show: (v) => v.kind === 'received', hint: 'Leave empty if you will pay later' }, { name: 'mode', label: 'Paid by', type: 'select', required: true, value: 'bank', options: me.modes.map((m) => ({ value: m, label: upi(m) })), show: (v) => v.kind === 'received' && v.paid }] : [])];
  return <FormDialog title="New purchase" width={920} fields={fields} submit={`Save, ${money(Math.round(total / 100) * 100)}`} onClose={onClose} onSubmit={async (f) => {
    await api('/purchases', { supplier_id: Number(f.supplier_id), supplier_invoice: f.supplier_invoice, date: f.date, receive: f.kind === 'received', paid: f.paid ? { amount: f.paid, mode: f.mode } : null, items: lines.map((l) => ({ product_id: l.p.id, qty: Number(l.qty), unit: l.unit, cost: paise(l.cost), gst_rate: Number(l.gst), serials: split(l.serials) })) }); onDone(); }}>
    {(v) => <VStack gap={3}><ProductPick label="Add a product" value={null} onChange={(x) => { const p = x?.auxiliaryData; if (p && !lines.some((l) => l.p.id === p.id)) setLines([...lines, { p, qty: '1', unit: 'base', cost: rupee(p.cost), gst: String(p.gst_rate), serials: '' }]); }} />
      {lines.map((l, i) => <div className="line" key={l.p.id}><HStack hAlign="between"><b>{pname(l.p)}</b><Button size="sm" variant="ghost" label="Remove" onClick={() => setLines(lines.filter((_, k) => k !== i))} /></HStack>
        <div className="fields" style={{ marginTop: 8 }}><TextInput label="Quantity" size="sm" inputMode="decimal" value={l.qty} onChange={(x) => set(i, { qty: x })} />{l.p.pack_size > 0 && <Selector label="In" size="sm" value={l.unit} options={[{ value: 'base', label: l.p.unit }, { value: 'pack', label: `${l.p.pack_name} of ${qty(l.p.pack_size, l.p.unit)}` }]} onChange={(unit) => set(i, { unit, cost: rupee(Math.round(unit === 'pack' ? l.p.cost * l.p.pack_size : l.p.cost)) })} />}<TextInput label={`Price per ${l.unit === 'pack' ? l.p.pack_name : l.p.unit}, before GST`} size="sm" inputMode="decimal" value={l.cost} onChange={(x) => set(i, { cost: x })} /><TextInput label="GST %" size="sm" inputMode="decimal" value={l.gst} onChange={(x) => set(i, { gst: x })} />
          {l.p.track_serial === 1 && v.kind === 'received' && <div className="wide"><TextArea label={`Serial numbers (${split(l.serials).length} of ${l.qty || 0})`} rows={3} width="100%" value={l.serials} onChange={(x) => set(i, { serials: x })} placeholder="Scan or type one per line" /></div>}</div></div>)}</VStack>}
  </FormDialog>;
}

function Purchase({ id, onClose, onDone }) {
  const me = useMe(), run = useAction(), { data: d, error, reload } = useLoad(`/purchases/${id}`), [open, setOpen] = useState(''), [got, setGot] = useState({}), refresh = () => { reload(); onDone(); };
  if (!d) return <Modal title="Purchase" onClose={onClose}><Loading error={error} /></Modal>;
  const p = d.purchase, at = (i) => got[i.id] ?? { qty: String(i.ordered), serials: '' };
  if (open === 'receive') return <FormDialog title={`Receive ${p.no}`} subtitle="Change the quantity if something is short" width={760} onClose={() => setOpen('')} submit="Add to stock" fields={[{ name: 'supplier_invoice', label: 'Supplier bill number', value: p.supplier_invoice }, { name: 'date', label: 'Arrived on', type: 'date', required: true, value: me.today, max: me.today }]} onSubmit={async (f) => { await run(() => api(`/purchases/${id}/receive`, { ...f, items: d.items.map((i) => ({ item_id: i.id, qty: Number(at(i).qty), serials: split(at(i).serials) })) }), (r) => r.short.length ? `Added. Short: ${r.short.map((s) => `${s.name} (${qty(s.received)} of ${qty(s.ordered)})`).join(', ')}` : 'Added to stock').then((r) => { if (!r) throw new Error('Not saved. Check the quantities and serial numbers.'); }); refresh(); }}>
    <div>{d.items.map((i) => <div className="line" key={i.id}><b>{i.brand} {i.name}</b> <span className="muted">ordered {qty(i.ordered, i.unit)}</span><div className="fields" style={{ marginTop: 8 }}><TextInput label="Arrived" inputMode="decimal" value={at(i).qty} onChange={(x) => setGot({ ...got, [i.id]: { ...at(i), qty: x } })} />{i.track_serial === 1 && <TextArea label={`Serial numbers (${split(at(i).serials).length} of ${at(i).qty || 0})`} rows={3} value={at(i).serials} onChange={(x) => setGot({ ...got, [i.id]: { ...at(i), serials: x } })} />}</div></div>)}</div></FormDialog>;
  if (open === 'return') return <ReturnGoods title={`Send goods back to ${d.supplier.name}`} damagedLabel="Take from damaged stock" items={d.items.map((i) => ({ id: i.id, name: `${i.brand} ${i.name}`, unit: i.unit, max: i.received - i.returned, serials: null, track: i.track_serial })).map((i) => i.track ? { ...i, typed: true } : i)} fields={[{ name: 'reason', label: 'Reason', required: true, wide: true }, { name: 'serials', label: 'Serial numbers going back, one per line', type: 'area', show: () => d.items.some((i) => i.track_serial) }]} onClose={() => setOpen('')} onDone={refresh} send={(items, f) => api(`/purchases/${id}/return`, { reason: f.reason, items: items.map((x) => ({ ...x, serials: d.items.find((i) => i.id === x.item_id).track_serial && x.qty ? split(f.serials) : [] })) })} />;
  return <Modal title={p.no} subtitle={`${d.supplier.name}, ${dmy(p.date)}${p.supplier_invoice ? `, bill ${p.supplier_invoice}` : ''}`} width={820} onClose={onClose}>
    <DataTable search={false} rows={d.items} columns={[{ key: 'name', label: 'Product', grow: 2, render: (i) => `${i.brand} ${i.name}` }, { key: 'ordered', label: 'Ordered', num: true }, { key: 'received', label: 'Arrived', num: true, render: (i) => <span className={`num ${p.status === 'received' && i.received < i.ordered ? 'owed' : ''}`}>{qty(i.received)}</span> }, { key: 'returned', label: 'Sent back', num: true }, { key: 'cost', label: 'Price', money: true, hidden: !me.can('cost') }, { key: 'gst_rate', label: 'GST %', num: true }, { key: 'taxable', label: 'Before GST', money: true, hidden: !me.can('cost') }]} />
    {me.can('cost') && <div style={{ maxWidth: 280, marginLeft: 'auto', width: '100%' }}><div className="sum"><span>Before GST</span><span className="num">{money(p.taxable)}</span></div><div className="sum"><span>GST</span><span className="num">{money(p.cgst + p.sgst + p.igst)}</span></div><div className="sum total"><span>Total</span><span className="num">{money(p.total)}</span></div></div>}
    <HStack hAlign="end" gap={2}>{p.status === 'ordered' && me.can('purchases') && <Button variant="ghost" label="Cancel order" onClick={() => run(() => api(`/purchases/${id}/cancel`, {}), 'Order cancelled').then(refresh)} />}{p.status === 'ordered' && me.can('receive') && <Button variant="primary" label="Goods arrived" onClick={() => setOpen('receive')} />}{p.status === 'received' && me.can('purchases') && <Button label="Send goods back" onClick={() => setOpen('return')} />}</HStack>
  </Modal>;
}

const supplierFields = [{ name: 'name', label: 'Supplier name', required: true, focus: true }, { name: 'contact', label: 'Contact person' }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'gstin', label: 'GSTIN' }, { name: 'state', label: 'State', type: 'select', options: STATES }, { name: 'credit_days', label: 'Days to pay', type: 'number', value: '30' }, { name: 'opening', label: 'Old balance', type: 'money', hint: 'What you owed them before using this app' }, { name: 'address', label: 'Address', wide: true }];
export function Suppliers({ id }) {
  const { data, error, reload } = useLoad(id ? null : '/suppliers'), [add, setAdd] = useState(false); if (id) return <Supplier id={id} />;
  return <Page title="Suppliers" actions={<Button variant="primary" label="New supplier" onClick={() => setAdd(true)} />}>
    {data && <Figures items={[['You owe in total', money(data.reduce((a, s) => a + Math.max(0, s.balance), 0))], ['Suppliers', data.length]]} />}
    <Panel>{data ? <DataTable rows={data} file="suppliers" empty="No suppliers yet" columns={[{ key: 'name', label: 'Supplier', grow: 2, render: (s) => <Link href={`#/suppliers/${s.id}`}>{s.name}</Link> }, { key: 'contact', label: 'Contact' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN', width: 160 }, { key: 'balance', label: 'You owe', money: true }]} /> : <Loading error={error} />}</Panel>
    {add && <FormDialog title="New supplier" fields={supplierFields} onClose={() => setAdd(false)} onSubmit={async (f) => { await api('/suppliers', { ...f, credit_days: f.credit_days || 0 }); reload(); }} />}
  </Page>;
}
function Supplier({ id }) {
  const me = useMe(), { data: d, error, reload } = useLoad(`/suppliers/${id}/ledger`), [open, setOpen] = useState(''); if (!d) return <Page title="Supplier"><Loading error={error} /></Page>;
  const s = d.party, close = () => setOpen('');
  return <Page title={s.name} note={[s.contact, s.phone, s.gstin].filter(Boolean).join(', ')} actions={<><Button variant="ghost" label="Edit" onClick={() => setOpen('edit')} />{me.can('pay') && <Button variant="primary" label="Pay supplier" onClick={() => setOpen('pay')} />}</>}>
    <Figures items={[[d.balance < 0 ? 'Advance with them' : 'You owe', money(Math.abs(d.balance))], ['Bought in total', money(d.entries.filter((e) => e.type === 'Purchase').reduce((a, e) => a + e.plus, 0))], ['Days to pay', s.credit_days]]} />
    <Panel title="Ledger"><DataTable rows={d.entries.map((e, i) => ({ ...e, key: i + 1 })).reverse()} columns={LEDGER('Purchase', 'Paid / returned')} file={`ledger-${s.name}`} /></Panel>
    {open === 'edit' && <FormDialog title="Edit supplier" row={s} fields={supplierFields} onClose={close} onSubmit={async (f) => { await put(`/suppliers/${s.id}`, { ...f, credit_days: f.credit_days || 0 }); reload(); }} />}
    {open === 'pay' && <FormDialog title="Pay supplier" subtitle={`You owe ${money(Math.max(0, d.balance))}`} row={{ amount: Math.max(0, d.balance) }} submit="Save payment" fields={[...payFields(me), { name: 'refund', label: 'They are giving money back to me', type: 'check', wide: true }]} onClose={close} onSubmit={async (f) => { await api('/supplier-payments', { ...f, supplier_id: s.id }); reload(); }} />}
  </Page>;
}
