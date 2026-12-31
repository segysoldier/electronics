import { Component, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { AppShell } from '@astryxdesign/core/AppShell';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Banner } from '@astryxdesign/core/Banner';
import { BarChart3, BookOpen, Boxes, Cctv, IndianRupee, KeyRound, LayoutDashboard, LogOut, MessageCircle, Package, ReceiptText, ScanBarcode, Settings as Cog, ShieldCheck, Tag, Truck, UserCheck, Users } from 'lucide-react';
import { shopTheme } from './theme/shop.js';
import './app.css';
import { api, put } from './lib.js';
import { FormDialog, Loading, Me } from './ui.jsx';
import { Gate } from './pages/gate.jsx';
import { Dashboard } from './pages/dashboard.jsx';
import { Sell } from './pages/sell.jsx';
import { Bills, Bill } from './pages/bills.jsx';
import { Products, Stock } from './pages/products.jsx';
import { Purchases, Suppliers } from './pages/purchases.jsx';
import { Customers } from './pages/customers.jsx';
import { Accounts } from './pages/accounts.jsx';
import { Marketing, Schemes } from './pages/marketing.jsx';
import { Cameras } from './pages/cameras.jsx';
import { Warranty } from './pages/warranty.jsx';
import { Insights } from './pages/insights.jsx';
import { Staff, Payslip } from './pages/staff.jsx';
import { Settings } from './pages/settings.jsx';

// path, label, icon, page, who may see it (any of these permissions)
const NAV = [
  ['Counter', [['', 'Dashboard', LayoutDashboard, Dashboard], ['sell', 'New bill', ScanBarcode, Sell, ['sell']], ['bills', 'Bills & returns', ReceiptText, Bills, ['sell', 'finance']], ['customers', 'Customers & udhaar', Users, Customers, ['customers']], ['warranty', 'Warranty claims', ShieldCheck, Warranty, ['claims']]]],
  ['Stock', [['products', 'Products', Package, Products], ['stock', 'Stock & counting', Boxes, Stock, ['stock', 'sell']], ['purchases', 'Purchases', Truck, Purchases, ['receive', 'purchases']], ['suppliers', 'Suppliers', IndianRupee, Suppliers, ['purchases']], ['cameras', 'CCTV check', Cctv, Cameras, ['cctv']]]],
  ['Business', [['accounts', 'Accounts & GST', BookOpen, Accounts, ['finance']], ['staff', 'Staff', UserCheck, Staff, ['attendance']], ['insights', 'Insights', BarChart3, Insights, ['insights']], ['schemes', 'Schemes', Tag, Schemes, ['marketing']], ['messages', 'WhatsApp', MessageCircle, Marketing, ['marketing']], ['settings', 'Settings', Cog, Settings, ['settings']]]],
];
const read = () => { const [path, q = ''] = location.hash.replace(/^#\/?/, '').split('?'); const [page = '', id] = path.split('/'); return { page, id, q: Object.fromEntries(new URLSearchParams(q)) }; };

// One broken page must not take the whole till down
class Guard extends Component {
  state = {};
  static getDerivedStateFromError = () => ({ broken: true });
  render() { return this.state.broken ? <div className="page"><Banner status="error" title="This page had a problem" description="Nothing that was saved is lost. Press F5 to load it again." /></div> : this.props.children; }
}

function App() {
  const [status, setStatus] = useState(null), [me, setMe] = useState(null), [error, setError] = useState(''), [at, setAt] = useState(read), [key, setKey] = useState(false);
  const load = async () => { try { const s = await api('/status'); setStatus(s); if (!s.setup) setMe(await api('/me').catch((e) => { if (e.status === 401) return null; throw e; })); } catch (e) { setError(e.message); } };
  useEffect(() => { load(); const f = () => setAt(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { document.title = me?.shop.name || status?.shop || 'Shop'; }, [me, status]);
  if (error || !status) return <Loading error={error} />;
  if (!me) return <Gate status={status} onDone={load} />;
  const may = (need) => !need || me.user.perms.includes('*') || need.some((p) => me.user.perms.includes(p));
  const all = NAV.flatMap(([, items]) => items), here = all.find(([p]) => p === at.page), View = at.page === 'bill' ? Bill : at.page === 'payslip' && may(['salary']) ? Payslip : here && may(here[4]) ? here[3] : null;
  const nav = <SideNav collapsible header={<SideNavHeading heading={me.shop.name || 'My shop'} subheading={`${me.user.name}, ${me.user.role_label}`} icon={<img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="32" height="32" />} headingHref="#/" />}
    footer={<><SideNavItem label="Change password" icon={KeyRound} onClick={() => setKey(true)} /><SideNavItem label="Sign out" icon={LogOut} onClick={async () => { sessionStorage.clear(); await api('/logout', {}).catch(() => {}); location.hash = ''; location.reload(); }} /></>}>
    {NAV.map(([title, items]) => { const seen = items.filter((i) => may(i[4])); return seen.length > 0 && <SideNavSection key={title} title={title}>{seen.map(([p, label, icon]) => <SideNavItem key={p} label={label} icon={icon} href={`#/${p}`} isSelected={at.page === p || (p === 'bills' && at.page === 'bill') || (p === 'staff' && at.page === 'payslip')} />)}</SideNavSection>; })}
  </SideNav>;
  return <Me.Provider value={{ ...me, reload: load }}><AppShell sideNav={nav} variant="elevated" banner={status.demo ? <Banner container="section" status="info" title={status.demo === true ? 'Sample shop. Everything here is made up, so try anything.' : status.demo} /> : undefined}>
    {View ? <Guard key={at.page + (at.id ?? '')}><View id={at.id} q={at.q} /></Guard> : <div className="page"><Banner status="warning" title="You do not have access to this page" description="Ask the owner to change your role if you need it." /></div>}
    {key && <FormDialog title="Change password" subtitle="You will sign in again with the new one" width={420} fields={[{ name: 'old', label: 'Present password', type: 'password', required: true, focus: true, wide: true, auto: 'current-password' }, { name: 'password', label: 'New password', type: 'password', required: true, wide: true, hint: 'At least 8 characters', auto: 'new-password' }]} onClose={() => setKey(false)} onSubmit={async (f) => { await put('/me/password', f); location.reload(); }} />}
  </AppShell></Me.Provider>;
}
createRoot(document.getElementById('root')).render(<StrictMode><Theme theme={shopTheme}><LayerProvider><App /></LayerProvider></Theme></StrictMode>);
