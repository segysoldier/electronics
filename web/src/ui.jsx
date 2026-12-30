import { createContext, useContext, useMemo, useState } from 'react';
import { Table, useTablePagination, proportional } from '@astryxdesign/core/Table';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Selector } from '@astryxdesign/core/Selector';
import { DateInput } from '@astryxdesign/core/DateInput';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Typeahead } from '@astryxdesign/core/Typeahead';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useToast } from '@astryxdesign/core/Toast';
import { api, dmy, download, iso, money, paise, pname, qty, rupee, shift } from './lib.js';

export const Me = createContext(null);
export const useMe = () => { const me = useContext(Me); return { ...me, can: (p) => me.user.perms.includes('*') || me.user.perms.includes(p) }; };

const Title = createContext(''); // so a screen reader can say which table it is in
export const Page = ({ title, note, actions, children }) => (
  <div className="page"><VStack gap={5}>
    <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}><div><Heading level={1}>{title}</Heading>{note && <div className="muted">{note}</div>}</div>{actions && <HStack gap={2} wrap="wrap">{actions}</HStack>}</HStack>
    <Title value={title}>{children}</Title>
  </VStack></div>
);
export const Panel = ({ title, actions, children }) => (
  <Card><VStack gap={3}>{(title || actions) && <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">{title && <Heading level={2}>{title}</Heading>}{actions}</HStack>}<div>{title ? <Title value={title}>{children}</Title> : children}</div></VStack></Card>
);
// A button inside a table row; the name of the row is added for screen readers
export const RowButton = ({ label, of, ...p }) => <Button size="sm" label={`${label} ${of}`} {...p}>{label}</Button>;
export const Loading = ({ error }) => error ? <Banner status="error" title={error} /> : <HStack hAlign="center" padding={8}><Spinner label="Loading" /></HStack>;
export const Figures = ({ items }) => (
  <div className="figures">{items.filter(Boolean).map(([label, value, { href, note, tone } = {}]) => { const T = href ? 'a' : 'div'; return <T key={label} className="figure" href={href}><span>{label}</span><b className={tone}>{value}</b>{note && <span>{note}</span>}</T>; })}</div>
);

// Runs an action, shows the result, and never fails silently
export function useAction() {
  const toast = useToast();
  return async (fn, done) => {
    try { const r = await fn(); if (done) toast({ body: typeof done === 'function' ? done(r) : done, isAutoHide: true }); return r ?? true; }
    catch (e) { toast({ body: e.message, type: 'error' }); return null; }
  };
}

// columns: { key, label, money, num, date, render, width }
export function DataTable({ rows, columns, search = true, file, empty = 'Nothing here yet', emptyNote, filters, pageSize = 25 }) {
  const [q, setQ] = useState(''), [page, setPage] = useState(1), title = useContext(Title);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? rows.filter((r) => { const s = columns.map((c) => c.text ? c.text(r) : c.date ? dmy(r[c.key]) : r[c.key]).join(' ').toLowerCase(); return words.every((w) => s.includes(w)); }) : rows;
  }, [rows, q, columns]);
  const last = Math.max(1, Math.ceil(found.length / pageSize)), at = Math.min(page, last);
  const pagination = useTablePagination({ page: at, onPageChange: setPage, totalItems: found.length, pageSize });
  const shown = columns.filter((c) => !c.hidden), act = shown.findIndex((c) => c.key === 'actions');
  if (act > 1 && innerWidth < 1100) shown.splice(1, 0, ...shown.splice(act, 1)); // buttons stay in reach on a phone or tablet
  const width = (c) => c.width ?? (c.money ? 95 : c.date ? 100 : c.num ? 80 : c.grow >= 2 ? 170 : 110);
  const cols = shown.map((c) => ({
    key: c.key, header: c.label, align: c.money || c.num ? 'end' : undefined, width: proportional(width(c), { minWidth: width(c) }),
    renderCell: (r) => c.render ? c.render(r) : c.money ? <span className="num">{money(r[c.key])}</span> : c.num ? <span className="num">{qty(r[c.key])}</span> : c.date ? <span className="num">{dmy(r[c.key])}</span> : r[c.key] || '-',
  }));
  return (
    <VStack gap={3}>
      {(search || filters || file) && <div className="toolbar">
        {search && <TextInput label="Search" isLabelHidden placeholder="Search" type="search" startIcon="search" value={q} onChange={(v) => { setQ(v); setPage(1); }} width={260} />}
        {filters}
        {file && rows.length > 0 && <Button label="Download for Excel" variant="ghost" onClick={() => download(file, found, columns.filter((c) => c.key !== 'actions'))} />}
      </div>}
      <Table aria-label={title} data={found.slice((at - 1) * pageSize, at * pageSize)} columns={cols} idKey={(r) => r.id ?? r.key ?? found.indexOf(r)} hasHover density="compact" plugins={{ pagination }}
        emptyState={<EmptyState isCompact title={rows.length ? 'No match' : empty} description={rows.length ? 'Try another word.' : emptyNote} />} />
    </VStack>
  );
}

export const productSource = (onlyStock) => ({ search: async (t) => (await api(`/products?limit=20&q=${encodeURIComponent(t)}`)).filter((p) => !onlyStock || p.available > 0).map(asProduct), bootstrap: async () => (await api('/products?limit=20')).map(asProduct) });
const asProduct = (p) => ({ id: String(p.id), label: `${pname(p)} · ${p.sku}`, auxiliaryData: p });
export const asCustomer = (c) => ({ id: String(c.id), label: c.phone ? `${c.name} · ${c.phone}` : c.name, auxiliaryData: c });
const customerSource = { search: async (t) => (await api('/customers')).filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(t.toLowerCase())).slice(0, 20).map(asCustomer), bootstrap: async () => (await api('/customers')).slice(0, 20).map(asCustomer) };
export const ProductPick = (p) => <Typeahead label="Product" searchSource={productSource()} hasEntriesOnFocus placeholder="Type a name, brand or SKU" width="100%" {...p} />;
export const CustomerPick = (p) => <Typeahead label="Customer" searchSource={customerSource} hasEntriesOnFocus placeholder="Name or mobile" width="100%" {...p} />;

export function Field({ f, value, set, all }) {
  const common = { label: f.label, description: f.hint, isRequired: f.required || undefined, width: '100%' };
  if (f.type === 'select') { const options = typeof f.options === 'function' ? f.options(all) : f.options; return <Selector {...common} options={options.map((o) => typeof o === 'string' ? { value: o, label: o[0].toUpperCase() + o.slice(1) } : o)} hasSearch={options.length > 12} {...(f.required ? { value: value || undefined } : { hasClear: true, value: value || null })} onChange={(v) => set(v ?? '')} />; }
  if (f.type === 'check') return <CheckboxInput label={f.label} description={f.hint} value={Boolean(value)} onChange={set} />;
  if (f.type === 'date') return <DateInput {...common} value={value || undefined} onChange={(v) => set(v ?? '')} min={f.min} max={f.max} hasClear={!f.required} format="date_long" />;
  if (f.type === 'area') return <TextArea {...common} value={value ?? ''} onChange={(v) => set(v)} rows={f.rows ?? 3} />;
  if (f.type === 'product') return <ProductPick {...common} value={value || null} onChange={set} />;
  if (f.type === 'customer') return <CustomerPick {...common} value={value || null} onChange={set} />;
  const number = f.type === 'money' || f.type === 'number';
  return <TextInput {...common} type={f.type === 'password' ? 'password' : f.type === 'tel' ? 'tel' : 'text'} inputMode={number ? 'decimal' : undefined} startIcon={undefined} placeholder={f.placeholder ?? (f.type === 'money' ? '₹' : undefined)} value={String(value ?? '')} onChange={(v) => set(v)} autoComplete={f.auto ?? 'off'} hasAutoFocus={f.focus} />;
}
// Turns what was typed into what the server expects: rupees to paise, picks to ids
export function readForm(fields, v) {
  const out = {};
  for (const f of fields) {
    if (f.show && !f.show(v)) continue;
    const x = v[f.name];
    if (f.type === 'money') { out[f.name] = paise(x); if (Number.isNaN(out[f.name])) throw new Error(`${f.label} should be a number`); }
    else if (f.type === 'number') { out[f.name] = x === '' || x == null ? '' : Number(x); if (Number.isNaN(out[f.name])) throw new Error(`${f.label} should be a number`); }
    else if (f.type === 'product' || f.type === 'customer') out[f.name] = x ? Number(x.id) : null;
    else out[f.name] = x ?? '';
    if (f.required && (out[f.name] === '' || out[f.name] == null)) throw new Error(`${f.label} is required`);
  }
  return out;
}
export const toForm = (fields, row = {}) => Object.fromEntries(fields.map((f) => [f.name, f.type === 'money' ? rupee(row[f.name] ?? f.value) : row[f.name] ?? f.value ?? (f.type === 'check' ? false : '')]));

export function FormDialog({ title, subtitle, fields, row, submit = 'Save', onSubmit, onClose, width = 640, children }) {
  const [v, setV] = useState(() => toForm(fields, row)), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); if (busy) return; setError(''); setBusy(true);
    try { await onSubmit(readForm(fields, v), v); onClose(); } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={width} maxHeight="90dvh" purpose="form">
      <form onSubmit={go}><VStack gap={4}>
        <DialogHeader title={title} subtitle={subtitle} onOpenChange={onClose} />
        {error && <Banner status="error" title={error} />}
        {typeof children === 'function' ? children(v, setV) : children}
        <div className="fields">{fields.filter((f) => !f.show || f.show(v)).map((f) => <div key={f.name} className={f.wide || f.type === 'area' ? 'wide' : ''}><Field f={f} value={v[f.name]} all={v} set={(x) => setV((o) => ({ ...o, [f.name]: x, ...f.then?.(x, o) }))} /></div>)}</div>
        <HStack hAlign="end" gap={2}><Button label="Cancel" variant="ghost" onClick={onClose} /><Button label={submit} type="submit" variant="primary" isLoading={busy} /></HStack>
      </VStack></form>
    </Dialog>
  );
}
export const Modal = ({ title, subtitle, onClose, width = 720, children }) => <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={width} maxHeight="90dvh"><VStack gap={4}><DialogHeader title={title} subtitle={subtitle} onOpenChange={onClose} />{children}</VStack></Dialog>;

export function useRange(preset = 'month') {
  const today = iso(new Date()), y = Number(today.slice(0, 4)), fy = Number(today.slice(5, 7)) >= 4 ? y : y - 1, month = today.slice(0, 8) + '01', lastEnd = shift(month, -1);
  const sets = { today: [today, today], week: [shift(today, -6), today], month: [month, today], last: [lastEnd.slice(0, 8) + '01', lastEnd], year: [`${fy}-04-01`, today] };
  const [r, set] = useState({ preset, from: sets[preset][0], to: sets[preset][1] });
  const control = <>
    <Selector label="Period" value={r.preset} width={190} options={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'year', label: 'This financial year' }, { value: 'own', label: 'Choose dates' }]} onChange={(p) => set(sets[p] ? { preset: p, from: sets[p][0], to: sets[p][1] } : { ...r, preset: p })} />
    {r.preset === 'own' && <><DateInput label="From" value={r.from} max={r.to} onChange={(from) => from && set({ ...r, from })} /><DateInput label="To" value={r.to} min={r.from} max={today} onChange={(to) => to && set({ ...r, to })} /></>}
  </>;
  return { ...r, query: `from=${r.from}&to=${r.to}`, control };
}

// WhatsApp opens in a new tab with the text ready; with the official API it is sent straight away
export function useWhatsApp() {
  const run = useAction();
  return ({ me, ...body }) => openWhatsApp(run, me.whatsapp.includes(body.kind), '/messages', body);
}
export async function openWhatsApp(run, automatic, path, body) {
  const tab = automatic ? null : window.open('', '_blank'); if (tab) tab.opener = null; // opened first, or the browser blocks it
  const r = await run(() => api(path, body), (x) => x.status === 'sent' ? 'Sent on WhatsApp' : x.status === 'failed' ? `Not sent: ${x.error}` : 'WhatsApp opened. Press send there.');
  if (r?.link && r.status === 'link' && tab) tab.location = r.link; else tab?.close();
}
