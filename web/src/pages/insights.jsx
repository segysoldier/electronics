import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { dmy, qty, useLoad } from '../lib.js';
import { DataTable, Loading, Page, Panel } from '../ui.jsx';

export function Insights() {
  const { data: d, error } = useLoad('/insights'), [tab, setTab] = useState('restock'); if (!d) return <Page title="Insights"><Loading error={error} /></Page>;
  const name = { key: 'name', label: 'Product', grow: 3, width: 190 }, stock = { key: 'available', label: 'In stock', num: true, render: (r) => <span className="num">{qty(r.available, r.unit)}</span> }, sold = { key: 'sold30', label: 'Sold in 30 days', num: true, width: 125 };
  return <Page title="Insights" note="Worked out from your own bills and stock. Nothing is sent outside the shop.">
    <Panel title="How the shop is doing"><ul style={{ margin: 0, paddingInlineStart: '1.2em', lineHeight: 1.7 }}>{d.summary.map((s) => <li key={s}>{s}</li>)}</ul></Panel>
    <TabList value={tab} onChange={setTab} hasDivider><Tab value="restock" label={`Order now (${d.restock.length})`} /><Tab value="fast" label="Selling fast" /><Tab value="slow" label="Not selling" /><Tab value="margin" label="Low margin" /><Tab value="season" label="Next month" /><Tab value="people" label="Customers" /></TabList>
    <Panel>
      {tab === 'restock' && <DataTable key="r" rows={d.restock} file="order-list" empty="Nothing needs ordering" columns={[name, { key: 'supplier', label: 'Supplier' }, stock, sold, { key: 'next30', label: 'Expected next 30 days', num: true, width: 160 }, { key: 'days_left', label: 'Lasts', num: true, render: (r) => r.days_left == null ? '-' : <Badge variant={r.days_left <= 7 ? 'error' : r.days_left <= 20 ? 'warning' : 'neutral'} label={`${r.days_left} days`} /> }, { key: 'on_order', label: 'On order', num: true }, { key: 'order', label: 'Order', num: true, render: (r) => <b className="num">{qty(r.order, r.unit)}</b> }]} />}
      {tab === 'fast' && <DataTable key="f" rows={d.fast} empty="No sales in the last 30 days" columns={[name, { key: 'category', label: 'Category' }, sold, stock]} />}
      {tab === 'slow' && <DataTable key="s" rows={d.slow} file="slow-stock" empty="Everything has sold in the last 60 days" columns={[name, { key: 'category', label: 'Category' }, stock, { key: 'idle', label: 'Days without a sale', num: true, width: 150 }, { key: 'stuck', label: 'Money stuck', money: true }]} />}
      {tab === 'margin' && <DataTable key="m" rows={d.low_margin} empty={`No product earns less than ${d.low_margin_pct}%`} columns={[name, { key: 'cost', label: 'Purchase price', money: true, width: 125 }, { key: 'price', label: 'Selling price', money: true }, { key: 'margin', label: 'Margin', num: true, render: (r) => <span className={`num ${r.margin < 0 ? 'owed' : ''}`}>{r.margin.toFixed(1)}%</span> }]} />}
      {tab === 'season' && <DataTable key="n" search={false} rows={d.seasons.map((s) => ({ ...s, id: s.name }))} empty="No big change expected next month" columns={[{ key: 'name', label: 'Category', grow: 2 }, { key: 'next', label: 'Compared with this month', grow: 2, render: (s) => { const p = Math.round((s.next / s.now - 1) * 100); return <Badge variant={p > 0 ? 'success' : 'neutral'} label={p > 200 ? `About ${(s.next / s.now).toFixed(0)} times as much` : `${Math.abs(p)}% ${p > 0 ? 'more' : 'less'}`} />; } }, { key: 'learned', label: 'Based on', render: (s) => s.learned ? 'Your last 12 months' : 'Usual season' }]} />}
      {tab === 'people' && <DataTable key="p" rows={d.customers} file="customer-groups" empty="No customers have bought yet" columns={[{ key: 'name', label: 'Customer', grow: 2 }, { key: 'group', label: 'Group', width: 160, render: (c) => <Badge variant={{ 'Top customer': 'success', Regular: 'info' }[c.group] ?? 'neutral'} label={c.group} /> }, { key: 'favourite', label: 'Buys most' }, { key: 'bills', label: 'Bills', num: true }, { key: 'spent', label: 'Spent', money: true }, { key: 'last', label: 'Last bought', date: true, render: (c) => dmy(c.last) }]} />}
    </Panel></Page>;
}
