import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, dmy, put, useLoad } from '../lib.js';
import { DataTable, FormDialog, Loading, Page, Panel, RowButton, useAction, useMe, useWhatsApp } from '../ui.jsx';

const TONE = { open: 'warning', 'sent to company': 'info', ready: 'success', closed: 'neutral', rejected: 'neutral' }, cap = (s) => s[0].toUpperCase() + s.slice(1);
export function Warranty() {
  const me = useMe(), run = useAction(), whatsapp = useWhatsApp(), { data, error, reload } = useLoad('/claims'), [q, setQ] = useState(''), [found, setFound] = useState(null), [open, setOpen] = useState(null);
  const find = async () => { if (q.trim()) { const r = await run(() => api(`/warranty/search?q=${encodeURIComponent(q)}`)); if (r) setFound(Array.isArray(r) ? r : []); } };
  const cover = (r) => !r.warranty_until ? <Badge label="No warranty" /> : r.warranty_until >= me.today ? <Badge variant="success" label={`Till ${dmy(r.warranty_until)}`} /> : <Badge variant="error" label={`Ended ${dmy(r.warranty_until)}`} />;
  return <Page title="Warranty claims">
    <Panel title="Find what was sold"><VStack gap={3}><form className="toolbar" onSubmit={(e) => { e.preventDefault(); find(); }}><TextInput label="Serial number, bill number, mobile or name" value={q} onChange={setQ} width={360} /><Button type="submit" variant="primary" label="Find" /></form>
      {found && <DataTable search={false} rows={found} empty="Nothing found" emptyNote="Check the number and try again." columns={[{ key: 'name', label: 'Product', grow: 2 }, { key: 'serials', label: 'Serial', render: (r) => r.serials.join(', ') || '-' }, { key: 'customer', label: 'Customer' }, { key: 'no', label: 'Bill', width: 150 }, { key: 'date', label: 'Sold on', date: true }, { key: 'warranty_until', label: 'Warranty', width: 160, render: cover }, { key: 'actions', label: '', render: (r) => <Button size="sm" label="Open claim" onClick={() => setOpen({ sold: r })} /> }]} />}</VStack></Panel>
    <Panel title="Claims">{data ? <DataTable rows={data} empty="No claims yet" columns={[{ key: 'no', label: 'Claim', width: 140 }, { key: 'product', label: 'Product', grow: 2 }, { key: 'serial', label: 'Serial' }, { key: 'customer', label: 'Customer' }, { key: 'issue', label: 'Problem' }, { key: 'in_warranty', label: 'Warranty', width: 100, render: (c) => <Badge variant={c.in_warranty ? 'success' : 'neutral'} label={c.in_warranty ? 'Covered' : 'Not covered'} /> }, { key: 'status', label: 'Status', width: 125, render: (c) => <Badge variant={TONE[c.status]} label={cap(c.status)} /> }, { key: 'actions', label: '', width: 190, render: (c) => <span style={{ display: 'flex', gap: 4 }}><RowButton label="Update" of={c.no} onClick={() => setOpen({ claim: c })} />{c.phone && <RowButton variant="ghost" label="Tell them" of={c.no} onClick={() => whatsapp({ kind: 'warranty', id: c.id, me })} />}</span> }]} /> : <Loading error={error} />}</Panel>
    {open?.sold && <FormDialog title="Open a claim" subtitle={open.sold.name} fields={[...(open.sold.serials.length ? [{ name: 'serial', label: 'Which piece?', type: 'select', required: true, value: open.sold.serials[0], options: open.sold.serials.map((s) => ({ value: s, label: s })) }] : []), { name: 'issue', label: 'What is the problem?', type: 'area', required: true }]} onClose={() => setOpen(null)} onSubmit={async (f) => { await api('/claims', { ...f, sale_item_id: open.sold.id }); reload(); }} />}
    {open?.claim && <FormDialog title={open.claim.no} subtitle={open.claim.product} row={open.claim} fields={[{ name: 'status', label: 'Status', type: 'select', required: true, options: me.claim_steps }, { name: 'note', label: 'Note for the customer', type: 'area', hint: 'Used in the WhatsApp message' }]} onClose={() => setOpen(null)} onSubmit={async (f) => { await put(`/claims/${open.claim.id}`, f); reload(); }} />}
  </Page>;
}
