import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { Selector } from '@astryxdesign/core/Selector';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { api, money, put, shift, useLoad } from '../lib.js';
import { DataTable, FormDialog, Loading, openWhatsApp, Page, Panel, useAction, useMe } from '../ui.jsx';

const KIND = { invoice: 'Bill', payment: 'Payment receipt', reminder: 'Udhaar reminder', offer: 'Offer', warranty: 'Warranty update' }, STATUS = { ready: ['warning', 'Waiting to send'], opened: ['success', 'Opened in WhatsApp'], sending: ['info', 'Sending'], sent: ['success', 'Sent'], failed: ['error', 'Failed'] };
export function Marketing() {
  const me = useMe(), run = useAction(), { data, error, reload } = useLoad('/messages'), { data: cats } = useLoad('/categories'), [offer, setOffer] = useState(''), [who, setWho] = useState('all'), [cat, setCat] = useState('');
  const people = who === 'all' ? '?type=all' : who === 'category' ? `?type=category&category_id=${cat}` : `?type=group&group=${encodeURIComponent(who)}`, { data: list } = useLoad(`/audience${people}`);
  const act = async (fn, done) => { await run(fn, done); reload(); };
  return <Page title="WhatsApp" actions={<Button label="Prepare udhaar reminders" onClick={() => act(() => api('/reminders', {}), (r) => r.count ? `${r.count} reminders ${r.sending ? 'are being sent' : 'ready below'}` : 'Nobody needs a reminder today')} />}>
    {!me.whatsapp && <Banner status="info" title="Messages open in WhatsApp for you to press send" description={me.can('settings') ? 'To send them automatically, connect the official WhatsApp Business API in Settings.' : 'The owner can turn on automatic sending in Settings.'} />}
    <Panel title="Send an offer"><VStack gap={3}>
      <div className="fields"><Selector label="Send to" value={who} onChange={setWho} width="100%" options={[{ value: 'all', label: 'Everyone who agreed to offers' }, { value: 'category', label: 'People who bought from a category' }, { value: 'Top customer', label: 'Top customers' }, { value: 'Regular', label: 'Regular customers' }, { value: 'New', label: 'New customers' }, { value: 'Not seen in 6 months', label: 'Not seen in 6 months' }]} />{who === 'category' && <Selector label="Category" hasSearch width="100%" value={cat || undefined} onChange={setCat} options={(cats ?? []).map((c) => ({ value: String(c.id), label: c.name }))} />}</div>
      <TextArea label="Offer" width="100%" value={offer} onChange={setOffer} rows={3} placeholder="Diwali offer: 15% off all LED panels till Sunday" description="The customer's name, your shop name and how to opt out are added for you. If someone replies STOP, open that customer and untick offers." />
      <HStack hAlign="end" vAlign="center" gap={3}><span className="muted">{list?.length ?? 0} customers will get this</span><Button variant="primary" label="Prepare messages" isDisabled={!offer.trim() || !list?.length} onClick={() => act(() => api('/campaign', { type: who === 'all' || who === 'category' ? who : 'group', group: who, category_id: cat, offer }), (r) => { setOffer(''); return `${r.count} messages ${r.sending ? 'are being sent' : 'ready below'}`; })} /></HStack></VStack></Panel>
    <Panel title="Messages">{data ? <DataTable rows={data} empty="No messages yet" columns={[{ key: 'name', label: 'Customer' }, { key: 'kind', label: 'Type', render: (m) => KIND[m.kind] }, { key: 'text', label: 'Message', grow: 4, width: 260 }, { key: 'status', label: 'Status', text: (m) => STATUS[m.status][1], render: (m) => <span title={m.error}><Badge variant={STATUS[m.status][0]} label={STATUS[m.status][1]} />{m.error && <div className="owed">{m.error}</div>}</span> }, { key: 'created_at', label: 'Date', date: true },
      { key: 'actions', label: '', width: 170, render: (m) => ['ready', 'failed'].includes(m.status) && <HStack gap={1}><Button size="sm" label="Send" onClick={() => openWhatsApp(run, me.whatsapp, `/messages/${m.id}/send`, {}).then(reload)} /><Button size="sm" variant="ghost" label="Delete" onClick={() => act(() => api(`/messages/${m.id}`, null, 'DELETE'))} /></HStack> }]} /> : <Loading error={error} />}</Panel>
  </Page>;
}

export function Schemes() {
  const me = useMe(), { data, error, reload } = useLoad('/schemes'), { data: cats } = useLoad('/categories'), [open, setOpen] = useState(null);
  const fields = [{ name: 'name', label: 'Scheme name', required: true, focus: true, wide: true }, { name: 'kind', label: 'Discount type', type: 'select', required: true, value: 'percent', options: [{ value: 'percent', label: 'Percent off' }, { value: 'flat', label: 'Rupees off each' }] }, { name: 'percent', label: 'Percent', type: 'number', required: true, show: (v) => v.kind === 'percent' }, { name: 'flat', label: 'Rupees off each', type: 'money', required: true, show: (v) => v.kind === 'flat' }, { name: 'category_id', label: 'Only this category', type: 'select', options: (cats ?? []).map((c) => ({ value: String(c.id), label: c.name })) }, { name: 'brand', label: 'Only this brand' }, { name: 'min_qty', label: 'Minimum quantity', type: 'number', value: '1' }, { name: 'starts', label: 'Starts', type: 'date', required: true, value: me.today }, { name: 'ends', label: 'Ends', type: 'date', required: true, value: shift(me.today, 30) }, { name: 'active', label: 'Running', type: 'check', value: true }];
  const state = (s) => !s.active ? ['neutral', 'Stopped'] : s.ends < me.today ? ['neutral', 'Ended'] : s.starts > me.today ? ['info', 'Starts later'] : ['success', 'Running'];
  return <Page title="Schemes" note="Running schemes are taken off the bill by themselves. If two fit, the bigger one is used." actions={<Button variant="primary" label="New scheme" onClick={() => setOpen({})} />}>
    <Panel>{data && cats ? <DataTable rows={data} empty="No schemes yet" columns={[{ key: 'name', label: 'Scheme', grow: 2, render: (s) => <Link href="#/schemes" onClick={(e) => { e.preventDefault(); setOpen(s); }}>{s.name}</Link> }, { key: 'value', label: 'Discount', render: (s) => s.kind === 'percent' ? `${s.value}%` : `${money(s.value)} each` }, { key: 'category', label: 'On', grow: 2, render: (s) => [s.product ?? s.category, s.brand].filter(Boolean).join(', ') || 'Everything' }, { key: 'starts', label: 'From', date: true }, { key: 'ends', label: 'To', date: true }, { key: 'active', label: 'Status', render: (s) => <Badge variant={state(s)[0]} label={state(s)[1]} /> }]} /> : <Loading error={error} />}</Panel>
    {open && <FormDialog title={open.id ? 'Edit scheme' : 'New scheme'} fields={fields} row={open.id && { ...open, active: Boolean(open.active), category_id: open.category_id ? String(open.category_id) : '', percent: open.kind === 'percent' ? open.value : '', flat: open.kind === 'flat' ? open.value : 0 }} onClose={() => setOpen(null)} onSubmit={async ({ percent, flat, ...f }) => { const b = { ...f, product_id: open.product_id, value: f.kind === 'percent' ? percent : flat }; open.id ? await put(`/schemes/${open.id}`, b) : await api('/schemes', b); reload(); }} />}
  </Page>;
}
