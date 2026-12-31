import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { VStack } from '@astryxdesign/core/VStack';
import { api, dmy, put, STATES, useLoad } from '../lib.js';
import { DataTable, Field, FormDialog, Loading, Page, Panel, readForm, toForm, useAction, useMe } from '../ui.jsx';

const SHOP = [{ name: 'name', label: 'Shop name', required: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'gstin', label: 'GSTIN' }, { name: 'state', label: 'State', type: 'select', options: STATES, hint: 'Decides CGST + SGST or IGST' }, { name: 'upi', label: 'UPI ID', hint: 'Printed on bills' }, { name: 'opening_cash', label: 'Cash in drawer when you started', type: 'money' }, { name: 'address', label: 'Address', wide: true }, { name: 'terms', label: 'Terms printed on the bill', type: 'area', rows: 2 }];
const RULES = [{ name: 'max_discount_pct', label: 'Most discount a salesperson can give (%)', type: 'number' }, { name: 'credit_days', label: 'Usual days to pay udhaar', type: 'number' }, { name: 'low_margin_pct', label: 'Low margin means below (%)', type: 'number' }, { name: 'lead_days', label: 'Days a supplier takes to deliver', type: 'number' }, { name: 'cover_days', label: 'Days of stock to order for', type: 'number' }, { name: 'cctv_window_min', label: 'Minutes to look for a matching bill', type: 'number' }, { name: 'locked_to', label: 'Books closed up to', type: 'date', hint: 'After filing GST, choose the last day filed. Nothing dated on or before it can then be added or cancelled.' }];
const TPL = [['tpl_invoice', 'Bill', '{name} {invoice} {amount} {paid} {balance} {shop}'], ['tpl_payment', 'Payment receipt', '{name} {amount} {balance} {shop}'], ['tpl_reminder', 'Udhaar reminder', '{name} {amount} {shop}'], ['tpl_offer', 'Offer', '{name} {offer} {shop}'], ['tpl_warranty', 'Warranty update', '{name} {product} {status} {shop}']].map(([name, label, hint]) => ({ name, label, hint: `You can use ${hint}`, type: 'area', rows: 2 }));
const REM = [{ name: 'reminder_hour', label: 'Prepare reminders at (hour, 0 to 23)', type: 'number' }, { name: 'reminder_gap_days', label: 'Days between reminders to one person', type: 'number' }];
const WA = [{ name: 'phone_id', label: 'Phone number ID' }, { name: 'token', label: 'Access token', type: 'password' }, { name: 'app_secret', label: 'App secret', type: 'password', hint: 'Only for delivery reports and STOP replies' }, { name: 'lang', label: 'Template language', value: 'en' }, ...['reminder', 'payment', 'invoice', 'offer', 'warranty'].map((k) => ({ name: 't_' + k, label: `${{ reminder: 'Udhaar reminder', payment: 'Payment receipt', invoice: 'Bill', offer: 'Offer', warranty: 'Warranty' }[k]} template name` })), { name: 'auto', label: 'Send udhaar reminders by themselves every day', type: 'check', wide: true }];

function Section({ title, note, fields, row, save }) {
  const [v, setV] = useState(() => toForm(fields, row)), run = useAction();
  return <Panel title={title}><form onSubmit={(e) => { e.preventDefault(); run(() => save(readForm(fields, v)), 'Saved'); }}><VStack gap={4}>{note && <div className="muted">{note}</div>}<div className="fields">{fields.map((f) => <div key={f.name} className={f.wide || f.type === 'area' ? 'wide' : ''}><Field f={f} value={v[f.name]} all={v} set={(x) => setV({ ...v, [f.name]: x })} /></div>)}</div><HStack hAlign="end"><Button type="submit" variant="primary" label="Save" /></HStack></VStack></form></Panel>;
}
export function Settings() {
  const me = useMe(), [tab, setTab] = useState('shop'), { data: d, error, reload } = useLoad('/settings'); if (!d) return <Page title="Settings"><Loading error={error} /></Page>;
  const saveShop = async (f) => { await put('/settings/shop', f); reload(); me.reload(); }, w = d.whatsapp;
  return <Page title="Settings"><TabList value={tab} onChange={setTab} hasDivider><Tab value="shop" label="Shop" /><Tab value="staff" label="Sign-ins" /><Tab value="wa" label="WhatsApp" /><Tab value="data" label="Backup & activity" /></TabList>
    {tab === 'shop' && <><Section title="Shop details" fields={SHOP} row={d.shop} save={saveShop} /><Section title="Rules" fields={RULES} row={d.shop} save={saveShop} /></>}
    {tab === 'staff' && <Staff />}
    {tab === 'wa' && <>{w.connected ? <Banner status="success" title="The official WhatsApp API is connected" description={me.whatsapp.length < 5 ? 'Kinds of message without a template name still open in WhatsApp for you to press send.' : undefined} /> : <Banner status="info" title="Works without setup: each message opens in WhatsApp and you press send" description="Fill the details below only if you want messages sent automatically. They come from your WhatsApp Business account at developers.facebook.com." />}
      <Section title="Reminders" fields={REM} row={d.shop} save={saveShop} /><Section title="Message wording" fields={TPL} row={d.shop} save={saveShop} />
      <Section title="Official WhatsApp API" note={`WhatsApp only allows approved templates outside a 24 hour chat. Template values must be in this order: reminder (name, amount, shop), payment (name, amount, balance, shop), bill (name, number, amount, balance, shop), offer (name, offer, shop), warranty (name, product, status, shop).${w.has_token ? ` The token${w.has_secret ? ' and app secret are' : ' is'} saved. Leave empty to keep.` : ''}`} fields={WA} row={{ ...w, ...Object.fromEntries(Object.entries(w.templates ?? {}).map(([k, v]) => ['t_' + k, v])) }} save={async (f) => { await put('/settings/whatsapp', { ...f, templates: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('t_')).map(([k, v]) => [k.slice(2), v])) }); reload(); me.reload(); }} />
      {w.verify && <Panel title="Delivery reports and STOP replies"><VStack gap={2}><div className="muted">Works when this app is online with HTTPS. In your Meta app open WhatsApp, Configuration, and enter these. Then subscribe to messages and user_preferences.</div><div>Callback URL: <b>{location.origin}/api/whatsapp-webhook</b></div><div>Verify token: <b>{w.verify}</b></div></VStack></Panel>}</>}
    {tab === 'data' && <Data />}
  </Page>;
}
function Staff() {
  const me = useMe(), { data, reload } = useLoad('/users'), [open, setOpen] = useState(null);
  return <Panel title="Who can sign in" actions={<Button variant="primary" label="Add person" onClick={() => setOpen({})} />}>{data && <DataTable search={false} rows={data} columns={[{ key: 'name', label: 'Name', render: (u) => <Link href="#/settings" onClick={(e) => { e.preventDefault(); setOpen(u); }}>{u.name}</Link> }, { key: 'username', label: 'Username' }, { key: 'role', label: 'Role', render: (u) => me.roles.find((r) => r.value === u.role).label }, { key: 'active', label: 'Status', render: (u) => <Badge variant={u.active ? 'success' : 'neutral'} label={u.active ? 'Can sign in' : 'Blocked'} /> }]} />}
    {open && <FormDialog title={open.id ? 'Edit person' : 'Add person'} row={open.id && { ...open, active: Boolean(open.active) }} fields={[{ name: 'name', label: 'Name', required: true, focus: true }, { name: 'username', label: 'Username', required: true }, { name: 'role', label: 'Role', type: 'select', required: true, options: me.roles, value: 'sales' }, { name: 'password', label: open.id ? 'New password' : 'Password', type: 'password', required: !open.id, hint: open.id ? 'Leave empty to keep the old one' : 'At least 8 characters', auto: 'new-password' }, { name: 'active', label: 'Can sign in', type: 'check', value: true }]} onClose={() => setOpen(null)} onSubmit={async (f) => { open.id ? await put(`/users/${open.id}`, f) : await api('/users', f); reload(); }} />}</Panel>;
}
// 'POST /sales → 12' in words; the first pattern that fits wins
const DID = [[/me\/password/, 'Changed their own password'], [/POST \/sales\/return/, 'Took goods back'], [/POST \/sales/, 'Made a bill'], [/staff-payments/, 'Paid a staff member'], [/PUT \/sales\/\d+\/seller/, 'Changed the seller of a bill'], [/attendance/, 'Marked attendance'], [/salary\/\d+\/void/, 'Cancelled a salary'], [/salary/, 'Made a salary'], [/\/staff/, 'person in Staff'], [/POST \/customer-payments/, 'Received a payment'], [/POST \/supplier-payments/, 'Paid a supplier'], [/POST \/expenses/, 'Added an expense'], [/POST \/owner-money/, 'Added an owner or bank entry'], [/\/void/, 'Cancelled a money entry'], [/cashbook\/close/, 'Closed the day'],
  [/stock\/adjust/, 'Changed stock'], [/stock\/count/, 'Counted stock'], [/reservations\/\d+\/release/, 'Released reserved goods'], [/reservations/, 'Reserved goods'], [/purchases\/\d+\/receive/, 'Received goods'], [/purchases\/\d+\/cancel/, 'Cancelled an order'], [/purchases\/\d+\/return/, 'Sent goods back'], [/purchases/, 'Entered a purchase'],
  [/products\/import/, 'Imported products'], [/promises/, 'Noted a promise'], [/claims/, 'warranty claim'], [/products/, 'product'], [/categories/, 'category'], [/customers/, 'customer'], [/suppliers/, 'supplier'], [/schemes/, 'scheme'], [/users/, 'sign-in'], [/cameras/, 'camera'], [/settings\/whatsapp/, 'WhatsApp settings'], [/settings/, 'shop settings'],
  [/campaign/, 'Prepared an offer'], [/reminders/, 'Prepared udhaar reminders'], [/DELETE \/messages/, 'Deleted a message'], [/messages/, 'Sent or opened a message'], [/cctv\/\d+\/review/, 'Reviewed a CCTV alert'], [/cctv/, 'Noted a movement']];
function said(line) {
  const [action, note] = line.split(' · ');
  const text = DID.find(([re]) => re.test(action))?.[1] ?? action, n = /(\d+)(?:\D*)$/.exec(action)?.[1];
  return `${/^[a-zW]/.test(text) ? (action.startsWith('PUT') ? 'Changed ' : 'Added ') : ''}${text}${n ? ` (no. ${n})` : ''}${note ? `: ${note}` : ''}`;
}
function Data() {
  const { data } = useLoad('/audit');
  return <><Panel title="Backup"><VStack gap={3}><div>A copy is made every day in <b>data/backups</b> and the last 30 are kept. Those copies are on the same computer, so also download one often and keep it on a pen drive or Google Drive.</div><div><Button label="Download backup now" variant="primary" href="/api/backup" /></div></VStack></Panel>
    <Panel title="Who changed what">{data && <DataTable rows={data} columns={[{ key: 'at', label: 'When', width: 150, render: (a) => <span className="num">{dmy(a.at)} {a.at.slice(11, 16)}</span> }, { key: 'user', label: 'Person' }, { key: 'action', label: 'What they did', grow: 3, text: (a) => said(a.action), render: (a) => said(a.action) }]} />}</Panel></>;
}
