import { useEffect, useRef, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Selector } from '@astryxdesign/core/Selector';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { api, money, paise, pname, qty, rupee, shift, useLoad } from '../lib.js';
import { asCustomer, CustomerPick, FormDialog, Modal, Page, useMe, useWhatsApp } from '../ui.jsx';
import { customerFields } from './customers.jsx';

const EMPTY = { lines: [], customer: null, discount: '', exchange: '', exchange_note: '', pay: [{ mode: 'cash', amount: '' }], due: '', note: '', reservation: null, seller: '' };
const KEY = 'unfinished-bill';
const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) ?? EMPTY; } catch { return EMPTY; } };
const serials = (l) => l.serials.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);

export function Sell({ q: query }) {
  const me = useMe(), whatsapp = useWhatsApp();
  const [b, setB] = useState(saved), [text, setText] = useState(''), [quote, setQuote] = useState(null), [problem, setProblem] = useState(''), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [done, setDone] = useState(null), [adding, setAdding] = useState(false), [ask, setAsk] = useState(false), n = useRef(0);
  const { data: found, reload } = useLoad(`/products?limit=30&q=${encodeURIComponent(text)}`), { data: sellers } = useLoad('/sellers'), { data: held } = useLoad(query.reservation ? '/reservations' : null);
  const set = (x) => setB((o) => ({ ...o, ...x })), line = (i, x) => setB((o) => ({ ...o, lines: o.lines.map((l, k) => k === i ? { ...l, ...x } : l) }));
  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(b)); }, [b]);
  useEffect(() => { // open a bill from a reservation
    const r = held?.find((x) => String(x.id) === query.reservation); if (!r) return;
    api(`/products/${r.product_id}`).then(({ product }) => setB({ ...EMPTY, reservation: r.id, customer: { id: String(r.customer_id), label: r.customer, auxiliaryData: { phone: r.phone } }, lines: [{ p: { ...product, available: product.available + r.qty }, qty: String(r.qty), unit: 'base', price: rupee(product.price), discount: '', serials: r.serials.join('\n') }] }));
  }, [held, query.reservation]);

  const add = (p, serial) => { setError(''); setB((o) => {
    const i = o.lines.findIndex((l) => l.p.id === p.id && l.unit === 'base');
    if (i < 0) return { ...o, lines: [...o.lines, { p, qty: '1', unit: 'base', price: rupee(p.price), discount: '', serials: serial ?? '' }] };
    if (serial && serials(o.lines[i]).includes(serial)) return o;
    return { ...o, lines: o.lines.map((l, k) => k === i ? { ...l, qty: String(Number(l.qty || 0) + 1), serials: serial ? [...serials(l), serial].join('\n') : l.serials } : l) };
  }); };
  const enter = async () => { // a scanner types the code and presses Enter
    const code = text.trim(); if (!code) return;
    try { const r = await api(`/scan?code=${encodeURIComponent(code)}`), p = r.product ?? (found?.length === 1 ? found[0] : null); if (p) { add(p, r.serial); setText(''); } else setError(`No product has the code "${code}"`); } catch (e) { setError(e.message); }
  };
  const body = () => ({ customer_id: b.customer ? Number(b.customer.id) : null, discount: paise(b.discount), reservation_id: b.reservation, staff_id: Number(b.seller) || null, note: b.note, due_date: b.due, exchange: { value: paise(b.exchange), note: b.exchange_note },
    items: b.lines.map((l) => ({ product_id: l.p.id, qty: Number(l.qty), unit: l.unit, price: paise(l.price), discount: paise(l.discount), serials: serials(l) })) });
  const key = JSON.stringify(body());
  useEffect(() => {
    if (!b.lines.length) { setQuote(null); setProblem(''); return; }
    const mine = ++n.current, t = setTimeout(async () => { try { const r = await api('/sales/quote', JSON.parse(key)); if (mine === n.current) { setQuote(r); setProblem(''); } } catch (e) { if (mine === n.current) { setQuote(null); setProblem(e.message); } } }, 150);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line

  const total = quote?.total ?? 0, exchange = paise(b.exchange) || 0;
  // One empty payment means "paid in full this way"
  const payments = b.pay.map((p, i) => ({ mode: p.mode, amount: p.amount === '' && i === 0 && b.pay.length === 1 ? Math.max(0, total - exchange) : paise(p.amount) || 0 }));
  const credit = total - exchange - payments.reduce((a, p) => a + p.amount, 0);
  const save = async (approve) => {
    setBusy(true); setError(''); setAsk(false);
    try { const r = await api('/sales', { ...body(), payments, approve_credit: approve === true }); setDone({ ...r, total, customer: b.customer }); setB(EMPTY); reload(); if (query.reservation) history.replaceState(null, '', '#/sell'); }
    catch (e) { if (e.message === 'CREDIT_LIMIT') setAsk(true); else setError(e.message); }
    setBusy(false);
  };
  const phone = b.customer?.auxiliaryData?.phone;
  return <Page title="New bill" actions={b.lines.length > 0 && <Button label="Clear bill" variant="ghost" onClick={() => setB(EMPTY)} />}>
    <div className="till">
      <Card padding={0}><div style={{ padding: 'var(--spacing-3)' }}><TextInput label="Scan or search" isLabelHidden size="lg" width="100%" startIcon="search" placeholder="Scan a barcode or serial, or type a product name" value={text} onChange={setText} onEnter={enter} hasAutoFocus hasClear /></div>
        {found?.length === 0 && <EmptyState isCompact title={text ? 'No product found' : 'No products yet'} description={text ? 'Check the spelling or scan again.' : 'Add products first, then bill them here.'} />}
        {found?.map((p) => <button key={p.id} type="button" className="pick" disabled={p.available <= 0} onClick={() => add(p)}><span>{pname(p)}<small>{p.sku}{p.location && `, shelf ${p.location}`}</small></span><span className={`num ${p.available <= p.min_stock ? 'owed' : 'muted'}`}>{p.available > 0 ? qty(p.available, p.unit) : 'Out of stock'}</span><b className="num">{money(p.price)}</b></button>)}
      </Card>
      <Card><VStack gap={3}>
        <HStack gap={2} vAlign="end"><div style={{ flex: 1 }}><CustomerPick value={b.customer} onChange={(customer) => set({ customer })} description="Needed only for udhaar, warranty or WhatsApp" /></div><Button label="New customer" onClick={() => setAdding(true)} /></HStack>
        {quote && b.customer && quote.balance > 0 && <div className="muted">Already owes <b className="owed">{money(quote.balance)}</b>, limit {money(quote.credit_limit)}</div>}
        {!b.lines.length && <EmptyState isCompact title="The bill is empty" description="Scan or tap products to add them." />}
        {b.lines.map((l, i) => { const ql = quote?.lines[i]; return <div className="line" key={l.p.id + l.unit + i}>
          <HStack hAlign="between" gap={2}><b>{pname(l.p)}</b><HStack gap={2} vAlign="center"><span className="num">{ql ? money(ql.net) : ''}</span><Button size="sm" variant="ghost" label="Remove" onClick={() => set({ lines: b.lines.filter((_, k) => k !== i) })} /></HStack></HStack>
          <div className="line-inputs"><TextInput label={l.unit === 'pack' ? `Quantity (${l.p.pack_name})` : `Quantity (${l.p.unit})`} size="sm" inputMode="decimal" value={l.qty} onChange={(v) => line(i, { qty: v })} /><TextInput label={`Price per ${l.unit === 'pack' ? l.p.pack_name : l.p.unit}`} size="sm" inputMode="decimal" value={l.price} onChange={(v) => line(i, { price: v })} /><TextInput label="Discount ₹" size="sm" inputMode="decimal" value={l.discount} onChange={(v) => line(i, { discount: v })} /></div>
          {l.p.pack_size > 0 && <div style={{ marginTop: 8 }}><Selector label="Sell by" size="sm" value={l.unit} options={[{ value: 'base', label: `Per ${l.p.unit}` }, { value: 'pack', label: `Full ${l.p.pack_name} (${qty(l.p.pack_size, l.p.unit)})` }]} onChange={(unit) => line(i, { unit, qty: '1', price: rupee(unit === 'pack' ? l.p.pack_price || Math.round(l.p.price * l.p.pack_size) : l.p.price) })} /></div>}
          {l.p.track_serial === 1 && <div style={{ marginTop: 8 }}><TextArea label={`Serial numbers (${serials(l).length} of ${l.qty || 0})`} rows={Math.min(4, Math.max(1, Number(l.qty) || 1))} size="sm" value={l.serials} onChange={(v) => line(i, { serials: v })} width="100%" placeholder="Scan or type one per line" status={serials(l).length === Number(l.qty) ? undefined : { type: 'warning' }} /></div>}
          {ql?.scheme && <div className="good">{ql.scheme}: {money(ql.scheme_off)} off</div>}
        </div>; })}
        {b.lines.length > 0 && <>
          <div className="fields"><TextInput label="Bill discount ₹" inputMode="decimal" value={b.discount} onChange={(discount) => set({ discount })} /><TextInput label="Old item exchange ₹" inputMode="decimal" value={b.exchange} onChange={(v) => set({ exchange: v })} />{exchange > 0 && <TextInput label="Which old item?" isRequired value={b.exchange_note} onChange={(v) => set({ exchange_note: v })} />}</div>
          {problem && <Banner status="warning" title={problem} />}
          {quote && <div>
            <div className="sum"><span>Items</span><span className="num">{money(quote.gross)}</span></div>
            {quote.discount > 0 && <div className="sum"><span>Discount</span><span className="num">{money(-quote.discount)}</span></div>}
            <div className="sum muted"><span>Includes GST</span><span className="num">{money(quote.cgst + quote.sgst + quote.igst)}</span></div>
            {quote.round_off !== 0 && <div className="sum muted"><span>Rounding</span><span className="num">{money(quote.round_off)}</span></div>}
            <div className="sum total"><span>Total</span><span className="num">{money(total)}</span></div>
            {quote.below_cost.length > 0 && <Banner status="warning" title={`Below purchase price: ${quote.below_cost.join(', ')}`} />}
            {quote.over_limit && <Banner status="warning" title={quote.over_limit} />}
          </div>}
          {sellers?.length > 0 && <Selector label="Sold by" value={b.seller || String(sellers.find((s) => s.user_id === me.user.id)?.id ?? '') || undefined} placeholder="Nobody in particular" options={sellers.map((s) => ({ value: String(s.id), label: s.name }))} onChange={(seller) => set({ seller })} />}
          <Heading level={3}>Payment</Heading>
          {b.pay.map((p, i) => <HStack key={i} gap={2} vAlign="end"><Selector label="Paid by" value={p.mode} width={130} options={me.modes.map((m) => ({ value: m, label: m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1) }))} onChange={(mode) => set({ pay: b.pay.map((x, k) => k === i ? { ...x, mode } : x) })} /><TextInput label="Amount ₹" inputMode="decimal" placeholder={b.pay.length === 1 ? String(Math.max(0, total - exchange) / 100) : '0'} value={p.amount} onChange={(amount) => set({ pay: b.pay.map((x, k) => k === i ? { ...x, amount } : x) })} />{i > 0 && <Button label="Remove" variant="ghost" onClick={() => set({ pay: b.pay.filter((_, k) => k !== i) })} />}</HStack>)}
          <HStack gap={2} wrap="wrap"><Button size="sm" label="Split payment" onClick={() => set({ pay: [...b.pay.map((p, i) => i || p.amount ? p : { ...p, amount: '0' }), { mode: 'upi', amount: '' }] })} /><Button size="sm" label="All on udhaar" onClick={() => set({ pay: [{ mode: 'cash', amount: '0' }] })} /><Button size="sm" label="Paid in full" onClick={() => set({ pay: [{ mode: b.pay[0].mode, amount: '' }] })} /></HStack>
          {credit > 0 && <div className="fields"><div><span className="muted">Goes to udhaar</span><div className="owed" style={{ fontSize: '1.25rem', fontWeight: 600 }}>{money(credit)}</div></div><DateInput label="Will pay by" value={b.due || shift(me.today, me.shop.credit_days)} min={me.today} onChange={(due) => set({ due: due ?? '' })} /></div>}
          {credit < 0 && <Banner status="warning" title={`Payment is ${money(-credit)} more than the bill`} />}
          {credit > 0 && !phone && <Banner status="warning" title="Udhaar needs a customer with a mobile number" />}
        </>}
        {error && <Banner status="error" title={error} />}
        <Button label={quote ? `Save bill, ${money(total)}` : 'Save bill'} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!quote || credit < 0} onClick={() => save()} />
      </VStack></Card>
    </div>
    {adding && <FormDialog title="New customer" fields={customerFields(me.can('credit'))} onClose={() => setAdding(false)} onSubmit={async (f) => { const { id } = await api('/customers', f); set({ customer: asCustomer({ ...f, id }) }); }} />}
    <AlertDialog isOpen={ask} onOpenChange={setAsk} title="Go past the udhaar limit?" description={`${b.customer?.label ?? ''} will owe ${money((quote?.balance ?? 0) + credit)}. The limit is ${money(quote?.credit_limit)}.`} actionLabel="Approve and save" actionVariant="primary" onAction={() => save(true)} />
    {done && <Modal title="Bill saved" subtitle={`${money(done.total)}${done.credit ? `, ${money(done.credit)} on udhaar` : ', paid'}`} width={440} onClose={() => setDone(null)}><HStack gap={2} wrap="wrap"><Button variant="primary" label="Print bill" href={`#/bill/${done.id}?print=1`} />{done.customer?.auxiliaryData?.phone && <Button label="Send on WhatsApp" onClick={() => whatsapp({ kind: 'invoice', id: done.id, me })} />}<Button label="Next bill" variant="ghost" onClick={() => setDone(null)} /></HStack></Modal>}
  </Page>;
}
