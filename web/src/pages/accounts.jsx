import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Link } from '@astryxdesign/core/Link';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { VStack } from '@astryxdesign/core/VStack';
import { Bars } from '../charts.jsx';
import { api, dmy, money, useLoad } from '../lib.js';
import { DataTable, Figures, FormDialog, Loading, Page, Panel, RowButton, useMe, useRange } from '../ui.jsx';
import { payFields } from './customers.jsx';

const mode = (m) => m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function Accounts() {
  const me = useMe(), [tab, setTab] = useState('cash'), r = useRange('month'), [open, setOpen] = useState(null), [n, setN] = useState(0), again = () => setN(n + 1), View = { cash: Cash, pnl: Profit, sales: SalesReport, gst: Gst }[tab];
  return <Page title="Accounts & GST" actions={<><Button label="Owner or bank entry" onClick={() => setOpen('owner')} /><Button label="Close the day" onClick={() => setOpen('close')} />{me.can('expenses') && <Button variant="primary" label="Add expense" onClick={() => setOpen('expense')} />}</>}>
    <TabList value={tab} onChange={setTab} hasDivider><Tab value="cash" label="Cashbook" /><Tab value="pnl" label="Profit & loss" /><Tab value="sales" label="Sales reports" /><Tab value="gst" label="GST" /></TabList>
    <div className="toolbar">{r.control}</div>
    <View key={tab + n} r={r} onVoid={(m) => setOpen(m)} />
    {open === 'expense' && <FormDialog title="Add expense" fields={[...payFields(me, [{ name: 'category', label: 'For', type: 'select', required: true, options: me.expenses, hint: 'Pay monthly staff from the Staff page instead, so it is not counted twice' }, { name: 'note', label: 'Note', wide: true }])]} onClose={() => setOpen(null)} onSubmit={async (f) => { await api('/expenses', f); again(); }} />}
    {open === 'owner' && <FormDialog title="Owner or bank entry" fields={[{ name: 'type', label: 'What happened?', type: 'select', required: true, value: 'transfer', wide: true, options: [{ value: 'transfer', label: 'Moved money, like cash put in the bank' }, { value: 'withdraw', label: 'Owner took money out' }, { value: 'invest', label: 'Owner put money in' }, { value: 'income', label: 'Other income, like selling an old exchanged item' }] }, ...payFields(me), { name: 'to', label: 'Moved to', type: 'select', required: true, value: 'bank', options: me.modes.map((m) => ({ value: m, label: mode(m) })), show: (v) => v.type === 'transfer' }, { name: 'note', label: 'Note' }]} onClose={() => setOpen(null)} onSubmit={async (f) => { await api('/owner-money', f); again(); }} />}
    {open === 'close' && <CloseDay me={me} onClose={() => setOpen(null)} onDone={again} />}
    {open?.id && <FormDialog title={`Cancel ${open.no}?`} subtitle={`${money(open.amount)}, ${open.party}. The entry stays visible but no longer counts.`} submit="Cancel this entry" fields={[{ name: 'reason', label: 'Reason', required: true, wide: true, focus: true }]} onClose={() => setOpen(null)} onSubmit={async (f) => { await api(`/money/${open.id}/void`, f); again(); }} />}
  </Page>;
}
function CloseDay({ me, onClose, onDone }) {
  const { data } = useLoad(`/cashbook?from=${me.today}&to=${me.today}`);
  return <FormDialog title="Close the day" subtitle={data ? `Cash in the drawer should be ${money(data.closing.cash)}` : 'Working out the cash...'} fields={[{ name: 'counted', label: 'Cash you counted', type: 'money', required: true, focus: true }, { name: 'note', label: 'Note', hint: 'If it does not match, say why' }]} onClose={onClose} onSubmit={async (f) => { await api('/cashbook/close', { ...f, date: me.today }); onDone(); }} />;
}
function Cash({ r, onVoid }) {
  const { data: d, error } = useLoad(`/cashbook?${r.query}`); if (!d) return <Loading error={error} />;
  const sum = (dir) => d.entries.filter((e) => e.dir === dir && !e.void && e.kind !== 'transfer').reduce((a, e) => a + e.amount, 0);
  return <VStack gap={5}><Figures items={[['Money in', money(sum('in')), { tone: 'good' }], ['Money out', money(sum('out'))], ...Object.entries(d.closing).filter(([m, v]) => v || m === 'cash').map(([m, v]) => [`${mode(m)} balance`, money(v), { note: `was ${money(d.opening[m])}` }])]} />
    <Panel title="Entries"><DataTable rows={d.entries.map((e) => ({ ...e, [e.dir]: e.void ? 0 : e.amount }))} file={`cashbook-${r.from}-${r.to}`} empty="No money moved in this period" columns={[{ key: 'date', label: 'Date', date: true }, { key: 'no', label: 'Number', width: 150, render: (e) => e.ref_type === 'sale' ? <Link href={`#/bill/${e.ref_id}`}>{e.no}</Link> : e.no }, { key: 'party', label: 'Who or what', grow: 2 }, { key: 'mode', label: 'By', width: 80, render: (e) => mode(e.mode) }, { key: 'in', label: 'In', money: true, render: (e) => <span className="num" style={e.void ? { textDecoration: 'line-through' } : undefined}>{e.dir === 'in' ? money(e.amount) : ''}</span> }, { key: 'out', label: 'Out', money: true, render: (e) => <span className="num" style={e.void ? { textDecoration: 'line-through' } : undefined}>{e.dir === 'out' ? money(e.amount) : ''}</span> }, { key: 'note', label: 'Note', render: (e) => e.void ? `Cancelled: ${e.void}` : e.note || e.reference || '-' }, { key: 'actions', label: '', width: 90, render: (e) => !e.void && e.ref_type !== 'return' && <RowButton variant="ghost" label="Cancel" of={e.no} onClick={() => onVoid(e)} /> }]} /></Panel>
    {d.closes.length > 0 && <Panel title="Day closings"><DataTable search={false} rows={d.closes.map((c) => ({ ...c, id: c.date }))} columns={[{ key: 'date', label: 'Date', date: true }, { key: 'expected', label: 'Should be', money: true }, { key: 'counted', label: 'Counted', money: true }, { key: 'x', label: 'Difference', money: true, render: (c) => <span className={`num ${c.counted < c.expected ? 'owed' : ''}`}>{money(c.counted - c.expected)}</span> }, { key: 'note', label: 'Note' }, { key: 'user', label: 'By' }]} /></Panel>}</VStack>;
}
function Profit({ r }) {
  const { data: p, error } = useLoad(`/reports/pnl?${r.query}`), { data: m } = useLoad('/reports/monthly'); if (!p) return <Loading error={error} />;
  const row = (l, v, c = '') => <div className={`sum ${c}`} key={l}><span>{l}</span><span className={`num ${v < 0 && c ? 'owed' : ''}`}>{money(v)}</span></div>, label = (x) => `${M[Number(x.month.slice(5)) - 1]}`, tip = (x) => `${label(x)} ${x.month.slice(0, 4)}`;
  return <div className="split"><Panel title="Profit & loss">
    {row('Sales before GST, less returns', p.sales)}{row('Cost of goods sold', -p.cost)}{row('Gross profit', p.gross, 'total')}{p.stock_loss !== 0 && row('Missing, thrown away or sent back stock', -p.stock_loss)}{p.exchange > 0 && row('Old items taken in exchange', -p.exchange)}{p.income > 0 && row('Other income', p.income)}{p.expenses.map((e) => row(e.category, -e.amount))}{p.rounding !== 0 && row('Rounding', p.rounding)}{row(p.net < 0 ? 'Net loss' : 'Net profit', p.net, 'total')}</Panel>
    {m && <VStack gap={5}><Panel title="Net profit by month"><Bars label="Net profit by month" rows={m.map((x) => ({ label: label(x), tip: tip(x), values: [x.net] }))} series={[{ name: 'Net profit', color: 'var(--series-1)' }]} width={520} /></Panel><Panel title="Money in and out by month"><Bars label="Money in and out by month" rows={m.map((x) => ({ label: label(x), tip: tip(x), values: [x.cash_in, x.cash_out] }))} series={[{ name: 'In', color: 'var(--series-1)' }, { name: 'Out', color: 'var(--series-2)' }]} width={520} /></Panel></VStack>}</div>;
}
const BY = { product: 'Product', category: 'Category', group: 'Category group', brand: 'Brand', customer: 'Customer', staff: 'Billed by', day: 'Day', month: 'Month', year: 'Year' };
function SalesReport({ r }) {
  const [by, setBy] = useState('product'), { data, error } = useLoad(`/reports/sales?by=${by}&${r.query}`);
  return <Panel>{data ? <DataTable key={by} rows={data.map((x, i) => ({ ...x, key: i + 1 }))} file={`sales-by-${by}-${r.from}-${r.to}`} empty="No sales in this period" filters={<Selector label="Group by" isLabelHidden value={by} onChange={setBy} width={180} options={Object.entries(BY).map(([value, l]) => ({ value, label: `By ${l.toLowerCase()}` }))} />} columns={[{ key: 'label', label: BY[by], grow: 3, width: 180, render: (x) => by === 'day' ? dmy(x.label) : x.label }, { key: 'qty', label: 'Quantity', num: true }, { key: 'returned', label: 'Returned', num: true }, { key: 'with_gst', label: 'Sales with GST', money: true, width: 125 }, { key: 'sales', label: 'Before GST', money: true }, { key: 'profit', label: 'Gross profit', money: true }]} /> : <Loading error={error} />}</Panel>;
}
function Gst({ r }) {
  const { data: d, error } = useLoad(`/reports/gst?${r.query}`); if (!d) return <Loading error={error} />;
  const cols = [{ key: 'rate', label: 'GST %', num: true, width: 70 }, ...['taxable', 'cgst', 'sgst', 'igst'].map((k) => ({ key: k, label: k === 'taxable' ? 'Before GST' : k.toUpperCase(), money: true }))], keyed = (a) => a.map((x, i) => ({ ...x, key: i + 1 }));
  return <VStack gap={5}><Figures items={[['GST collected on sales', money(d.out_tax)], ['GST paid on purchases', money(d.in_tax)], [d.payable < 0 ? 'Credit left over' : 'Difference to pay', money(Math.abs(d.payable)), { note: 'Confirm with your CA before filing' }]]} />
    <div className="split"><Panel title="On sales"><DataTable search={false} rows={keyed(d.output)} columns={cols} file={`gst-sales-${r.from}-${r.to}`} /></Panel><Panel title="On purchases"><DataTable search={false} rows={keyed(d.input)} columns={cols} file={`gst-purchases-${r.from}-${r.to}`} /></Panel></div>
    <Panel title="Bill by bill"><DataTable rows={d.register.map((x) => ({ ...x, id: x.no }))} file={`gst-register-${r.from}-${r.to}`} columns={[{ key: 'no', label: 'Number', width: 150 }, { key: 'date', label: 'Date', date: true }, { key: 'customer', label: 'Customer', grow: 2 }, { key: 'gstin', label: 'GSTIN', width: 160 }, ...cols.slice(1), { key: 'total', label: 'Total', money: true }]} /></Panel>
    <Panel title="HSN summary"><DataTable rows={keyed(d.hsn)} file={`hsn-${r.from}-${r.to}`} columns={[{ key: 'hsn', label: 'HSN' }, { key: 'unit', label: 'Unit' }, { key: 'rate', label: 'GST %', num: true }, { key: 'qty', label: 'Quantity', num: true }, { key: 'taxable', label: 'Before GST', money: true }, { key: 'tax', label: 'GST', money: true }]} /></Panel></VStack>;
}
