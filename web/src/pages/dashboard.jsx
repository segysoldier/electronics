import { Button } from '@astryxdesign/core/Button';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Bars, Meters } from '../charts.jsx';
import { dmy, whole, qty, short, useLoad } from '../lib.js';
import { Figures, Loading, Page, Panel, useMe } from '../ui.jsx';

export function Dashboard() {
  const { can, today, shop } = useMe(), { data: d, error } = useLoad('/dashboard');
  if (!d) return <Page title="Dashboard"><Loading error={error} /></Page>;
  return <Page title="Dashboard" note={dmy(today)} actions={<>{can('purchases') && <Button label="Enter a purchase" href="#/purchases?new=1" />}{can('sell') && <Button label="New bill" variant="primary" href="#/sell" />}</>}>
    {can('settings') && !(shop.gstin && shop.state) && <Banner status="info" title="Add your GSTIN and state before the first real bill" description="They are printed on every bill and decide CGST and SGST or IGST." endContent={<Button size="sm" label="Open settings" href="#/settings" />} />}
    <section className="today">
      <div><p>Sold today</p><div className="big">{whole(d.today.sales)}</div><p>{d.today.bills} {d.today.bills === 1 ? 'bill' : 'bills'}{d.today.profit != null && `, ${whole(d.today.profit)} gross profit`}</p></div>
      <Bars label="Sales in the last 30 days" height={130} every={5} rows={d.days.map((x) => ({ label: dmy(x.day).slice(0, -5), tip: dmy(x.day), values: [x.sales] }))} series={[{ name: 'Sales', color: '#ffd23f' }]} />
    </section>
    <Figures items={[
      ['Sales this month', whole(d.month.sales), { note: `${d.month.bills} bills` }], ['Sales this financial year', whole(d.year.sales)],
      d.month.profit != null && ['Gross profit this month', whole(d.month.profit), { href: '#/accounts' }],
      d.udhaar && ['Customers owe you', whole(d.udhaar.total), { href: '#/customers', tone: d.udhaar.overdue ? 'owed' : '', note: d.udhaar.overdue ? `${whole(d.udhaar.overdue)} overdue` : `${d.udhaar.people} customers` }],
      d.supplier_due != null && ['You owe suppliers', whole(d.supplier_due), { href: '#/suppliers' }],
      d.purchases != null && ['Purchases this month', whole(d.purchases), { href: '#/purchases' }], d.expenses != null && ['Expenses this month', whole(d.expenses), { href: '#/accounts' }],
      ['Products', qty(d.stock.products), { href: '#/products', note: `${d.stock.low} low on stock` }], d.stock.value != null && ['Stock value', whole(Math.round(d.stock.value)), { note: 'at purchase price' }],
      ['Units sold this month', qty(d.sold.sold), { note: `${qty(d.sold.returned)} returned` }],
      d.cctv_count != null && ['CCTV alerts', d.cctv_count, { href: '#/cameras', tone: d.cctv_count ? 'owed' : 'good' }], d.claims != null && ['Open warranty claims', d.claims, { href: '#/warranty' }],
    ]} />
    <div className="split">
      <Panel title="Running low">{d.low.length ? <ul className="linklist">{d.low.map((p) => <li key={p.id}><span>{p.brand} {p.name} {p.variant}</span><span className="num"><b className={p.available ? '' : 'owed'}>{qty(p.available, p.unit)}</b> <span className="muted">of {qty(p.min_stock)}</span></span></li>)}</ul> : <div className="muted">Everything is above its low stock level.</div>}</Panel>
      {d.upcoming && <Panel title="Payments due this week">{d.upcoming.length ? <ul className="linklist">{d.upcoming.map((c) => <li key={c.id}><a href={`#/customers/${c.id}`}>{c.name}</a><span className="num">{c.promise && <Badge variant={c.promise === 'broken' ? 'error' : 'info'} label={c.promise === 'broken' ? 'Promise missed' : 'Promised'} />} {dmy(c.date)} <b>{whole(c.balance)}</b></span></li>)}</ul> : <div className="muted">No customer payment is due in the next 7 days.</div>}</Panel>}
      {d.top && <Panel title="Most profitable this month">{d.top.length ? <Meters fmt={short} rows={d.top.map((r) => ({ label: r.label, value: r.profit }))} /> : <div className="muted">No sales yet this month.</div>}</Panel>}
      {d.categories && <Panel title="Sales by category this month">{d.categories.length ? <Meters fmt={short} rows={d.categories.map((r) => ({ label: r.label, value: r.with_gst }))} /> : <div className="muted">No sales yet this month.</div>}</Panel>}
      {d.cctv?.length > 0 && <Panel title="Goods moved without a record"><ul className="linklist">{d.cctv.map((e) => <li key={e.id}><span>{e.product ?? 'Something'} went {e.dir} at {e.camera}</span><span className="num">{dmy(e.at)} {e.at.slice(11, 16)}</span></li>)}</ul></Panel>}
    </div>
  </Page>;
}
