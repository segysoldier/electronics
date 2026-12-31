import { useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { api, dmy, money, put, qty, STATES, useLoad, words } from '../lib.js';
import { DataTable, FormDialog, Loading, Page, Panel, RowButton, useMe, useRange, useWhatsApp } from '../ui.jsx';

const COLS = [
  { key: 'no', label: 'Bill', width: 150, render: (r) => <Link href={`#/bill/${r.id}`}>{r.no}</Link> }, { key: 'date', label: 'Date', date: true }, { key: 'customer', label: 'Customer', grow: 2, width: 160 }, { key: 'items', label: 'Items', num: true, width: 70 },
  { key: 'total', label: 'Total', money: true }, { key: 'paid', label: 'Paid at billing', money: true, width: 125 }, { key: 'returned', label: 'Returned', money: true }, { key: 'user', label: 'Billed by' },
];
export function Bills() {
  const r = useRange('month'), { data, error } = useLoad(`/sales?${r.query}`), { can } = useMe();
  return <Page title="Bills & returns" note="Open a bill to print it, send it or take goods back" actions={can('sell') && <Button label="New bill" variant="primary" href="#/sell" />}>{data?.length === 5000 && <Banner status="info" title="Only the latest 5,000 bills are shown. Choose a shorter period to see the rest." />}<Panel>{data ? <DataTable rows={data} columns={COLS} file={`bills-${r.from}-${r.to}`} filters={r.control} empty="No bills in this period" /> : <Loading error={error} />}</Panel></Page>;
}

const REFUND = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }];
export function Bill({ id, q }) {
  const me = useMe(), { data: d, error, reload } = useLoad(`/sales/${id}`), [size, setSize] = useState(() => localStorage.getItem('paper') ?? 'a4'), [back, setBack] = useState(false), [note, setNote] = useState(null), [seller, setSeller] = useState(false), whatsapp = useWhatsApp();
  useEffect(() => { if (d && q.print) { history.replaceState(null, '', `#/bill/${id}`); setTimeout(() => print(), 300); } }, [d]); // eslint-disable-line
  if (!d) return <Page title="Bill"><Loading error={error} /></Page>;
  const { sale: s, shop, customer: c } = d, place = STATES.find((x) => x.value === (c?.state || shop.state)), left = d.items.some((i) => i.returned < i.qty);
  const n = d.returns.find((r) => r.id === note), doc = n ?? s, inter = doc.igst > 0, rounding = doc.total - doc.taxable - doc.cgst - doc.sgst - doc.igst; // n: a credit note is on the paper instead of the bill
  const lines = n ? n.items : d.items, rates = [...new Set(lines.map((i) => i.gst_rate))].sort((a, b) => a - b).map((rate) => { const at = lines.filter((i) => i.gst_rate === rate), sum = (k) => at.reduce((a, i) => a + i[k], 0); return { rate, taxable: sum('taxable'), tax: sum('tax') }; });
  return <Page title={doc.no} note={n ? `Credit note for bill ${s.no}` : `Billed by ${d.user ?? '-'} on ${dmy(s.date)}${d.seller ? `, sold by ${d.seller}` : ''}`} actions={<>
    <SegmentedControl label="Paper size" value={size} onChange={(v) => { setSize(v); localStorage.setItem('paper', v); }}><SegmentedControlItem value="a4" label="A4" /><SegmentedControlItem value="slip" label="Thermal roll" /></SegmentedControl>
    {n && <Button label="Show the bill" variant="ghost" onClick={() => setNote(null)} />}{!n && me.can('attendance') && <Button label="Change seller" variant="ghost" onClick={() => setSeller(true)} />}{!n && me.can('returns') && left && <Button label="Take goods back" onClick={() => setBack(true)} />}{!n && c?.phone && me.can('sell') && <Button label="Send on WhatsApp" onClick={() => whatsapp({ kind: 'invoice', id: s.id, me })} />}<Button label="Print" variant="primary" onClick={() => print()} /></>}>
    {!shop.gstin && <Banner status="warning" title="This bill shows GST but the shop has no GSTIN" description="The owner can add it in Settings. A shop that is not registered for GST must not charge it." />}
    <article className={`paper ${size === 'slip' ? 'slip' : ''}`}>
      <div className="two"><div><h1>{shop.name}</h1><p>{shop.address}</p>{shop.phone && <p>Phone: {shop.phone}</p>}{shop.gstin && <p>GSTIN: {shop.gstin}</p>}</div><div><p><b>{n ? 'CREDIT NOTE' : shop.gstin ? 'TAX INVOICE' : 'INVOICE'}</b></p><p>No: {doc.no}</p><p>Date: {dmy(doc.date)}</p>{n && <p>For bill {s.no} of {dmy(s.date)}</p>}<p>Place of supply: {place ? `${place.label} (${place.value})` : '-'}</p></div></div>
      <p style={{ marginTop: 12 }}><b>Bill to:</b> {c ? `${c.name}${c.phone ? `, ${c.phone}` : ''}` : 'Walk-in customer'}</p>{c?.address && <p>{c.address}</p>}{c?.gstin && <p>GSTIN: {c.gstin}</p>}
      {n ? <table><thead><tr><th>Item</th><th className="a4">HSN</th><th className="r">Qty</th><th className="r a4">GST</th><th className="r">Amount</th></tr></thead><tbody>{n.items.map((i, k) => <tr key={k}><td>{i.name}{i.serials.length > 0 && <div>S/N: {i.serials.join(', ')}</div>}</td><td className="a4">{i.hsn}</td><td className="r">{qty(i.qty, i.unit)}</td><td className="r a4">{i.gst_rate}%</td><td className="r">{money(i.taxable + i.tax, 2)}</td></tr>)}</tbody></table> : <table><thead><tr><th>Item</th><th className="a4">HSN</th><th className="r">Qty</th><th className="r a4">Rate</th><th className="r a4">Discount</th><th className="r a4">GST</th><th className="r">Amount</th></tr></thead><tbody>{d.items.map((i) => <tr key={i.id}><td>{i.name}{i.serials.length > 0 && <div>S/N: {i.serials.join(', ')}</div>}{i.warranty_until && <div>Warranty till {dmy(i.warranty_until)}</div>}</td><td className="a4">{i.hsn}</td><td className="r">{i.pack ? `${i.pack} (${qty(i.qty, i.unit)})` : qty(i.qty, i.unit)}</td><td className="r a4">{money(i.price)}</td><td className="r a4">{i.discount ? money(i.discount) : '-'}</td><td className="r a4">{i.gst_rate}%</td><td className="r">{money(i.net, 2)}</td></tr>)}</tbody></table>}
      {rates.length > 1 && <table><thead><tr><th>GST</th><th className="r">Taxable value</th>{inter ? <th className="r">IGST</th> : <><th className="r">CGST</th><th className="r">SGST</th></>}</tr></thead><tbody>{rates.map((r) => <tr key={r.rate}><td>{r.rate}%</td><td className="r">{money(r.taxable, 2)}</td>{inter ? <td className="r">{money(r.tax, 2)}</td> : <><td className="r">{money(r.tax / 2, 2)}</td><td className="r">{money(r.tax / 2, 2)}</td></>}</tr>)}</tbody></table>}
      <div className="two"><div className="a4"><p>{words(doc.total)}</p>{n ? <p>Reason: {n.reason}</p> : shop.upi && <p>UPI: {shop.upi}</p>}<p style={{ marginTop: 12 }}>{shop.terms}</p></div><div style={{ minWidth: 230 }}>
        {[['Taxable value', doc.taxable], inter ? ['IGST', doc.igst] : ['CGST', doc.cgst], !inter && ['SGST', doc.sgst], rounding && ['Rounding', rounding]].filter(Boolean).map(([k, v]) => <div className="sum" key={k}><span>{k}</span><span className="num">{money(v, 2)}</span></div>)}
        <div className="sum" style={{ fontWeight: 700, fontSize: 16, borderTop: '1px solid #111' }}><span>Total</span><span className="num">{money(doc.total, 2)}</span></div>
        {!n && d.payments.map((p, i) => <div className="sum" key={i}><span>{p.mode === 'exchange' ? `Exchange: ${p.reference}` : `Paid by ${p.mode === 'upi' ? 'UPI' : p.mode}`}</span><span className="num">{money(p.amount)}</span></div>)}
        {!n && s.total > d.paid && <div className="sum"><b>On udhaar at billing{s.due_date && `, due ${dmy(s.due_date)}`}</b><b className="num">{money(s.total - d.paid)}</b></div>}
      </div></div>
      <div className="two a4" style={{ marginTop: 40 }}><span>Customer signature</span><span>For {shop.name}</span></div>
    </article>
    {d.returns.length > 0 && <Panel title="Goods returned"><DataTable search={false} rows={d.returns} columns={[{ key: 'no', label: 'Credit note', width: 150 }, { key: 'date', label: 'Date', date: true }, { key: 'reason', label: 'Reason', grow: 2 }, { key: 'total', label: 'Amount', money: true }, { key: 'actions', label: '', width: 120, render: (r) => <RowButton label="Credit note" of={r.no} onClick={() => { setNote(r.id); scrollTo(0, 0); document.querySelector('.page')?.scrollIntoView(); }} /> }]} /></Panel>}
    {seller && <ChangeSeller sale={s} onClose={() => setSeller(false)} onDone={reload} />}
    {back && <ReturnGoods title="Take goods back" items={d.items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, max: i.qty - i.returned, serials: i.track_serial ? i.serials.filter((x) => !i.back?.includes(x)) : null }))} onClose={() => setBack(false)} onDone={reload}
      fields={[{ name: 'reason', label: 'Reason', required: true, wide: true }, { name: 'refund_mode', label: 'Give the money back by', type: 'select', required: true, value: c ? 'adjust' : 'cash', options: c ? [{ value: 'adjust', label: 'Reduce udhaar / keep as credit' }, ...REFUND] : REFUND, hint: c ? 'If they still owe you, that is cleared first' : undefined }]}
      send={(items, f) => api('/sales/return', { sale_id: s.id, items, ...f })} />}
  </Page>;
}

function ChangeSeller({ sale, onClose, onDone }) {
  const { data, error } = useLoad(`/attendance?month=${sale.date.slice(0, 7)}`); if (!data) return error ? <Banner status="error" title={error} /> : null;
  return <FormDialog title="Who sold this?" subtitle="Their commission is worked out from it" width={440} row={{ staff_id: sale.staff_id ? String(sale.staff_id) : '' }} fields={[{ name: 'staff_id', label: 'Sold by', type: 'select', required: true, wide: true, options: data.staff.map((x) => ({ value: String(x.id), label: x.name })) }]} onClose={onClose} onSubmit={async (f) => { await put(`/sales/${sale.id}/seller`, { staff_id: Number(f.staff_id) }); onDone(); }} />;
}

// Used for customer returns and for sending goods back to a supplier
export function ReturnGoods({ title, items, fields, send, onClose, onDone, damagedLabel = 'Damaged' }) {
  const [v, setV] = useState({}), at = (i) => v[i.id] ?? {}, set = (i, x) => setV({ ...v, [i.id]: { ...at(i), ...x } });
  return <FormDialog title={title} fields={fields} submit="Save return" width={720} onClose={onClose} onSubmit={async (f) => { await send(items.map((i) => ({ item_id: i.id, qty: i.serials ? at(i).serials?.length ?? 0 : Number(at(i).qty || 0), serials: at(i).serials ?? [], damaged: Boolean(at(i).damaged) })), f); onDone(); }}>
    <div>{items.filter((i) => i.max > 0).map((i) => <div className="line" key={i.id}><b>{i.name}</b><div className="fields" style={{ marginTop: 8 }}>
      {i.serials ? <div>{i.serials.map((s) => <CheckboxInput key={s} label={s} value={Boolean(at(i).serials?.includes(s))} onChange={(on) => set(i, { serials: on ? [...(at(i).serials ?? []), s] : at(i).serials.filter((x) => x !== s) })} />)}</div> : <TextInput label={`How many? (up to ${qty(i.max, i.unit)})`} inputMode="decimal" value={at(i).qty ?? ''} onChange={(x) => set(i, { qty: x })} />}
      <CheckboxInput label={damagedLabel} value={Boolean(at(i).damaged)} onChange={(x) => set(i, { damaged: x })} /></div></div>)}</div>
  </FormDialog>;
}
