import { useEffect, useState } from 'react';
import {
  Factory, LayoutDashboard, ShoppingCart, Receipt, Boxes, Cog, BarChart3,
  CalendarClock, Sparkles, ShieldCheck, FlaskConical, Settings, Users, KeyRound, LogOut,
  Wallet, Calculator, Activity,
} from 'lucide-react';
import { useApp } from './lib/store';
import { cn } from './lib/utils';
import { useAuth } from './lib/auth';
import { LoginPage, ChangePasswordPage, UserManagement } from './pages/Identity';
import { Overview, Benchmark } from './pages/Overview';
import { AssistantWorkspace, PlanningWorkspace } from './pages/Advanced';
import { OrdersWorkspace, BillingWorkspace, InventoryWorkspace, ProductionWorkspace, BomWorkspace } from './pages/Operations';
import { Reports, Audit, ProductionIntelligence } from './pages/Insight';
import { PaymentsWorkspace, CostingWorkspace } from './pages/Finance';
import { MasterDataPage, UnitsPage, FactorySettingsPage, PurchasesPage } from './pages/Foundation';

const NAV: [string, string, any, any, string[]][] = [
  ['overview', 'Overview', LayoutDashboard, Overview, ['dashboard:read']],
  ['orders', 'Orders', ShoppingCart, OrdersWorkspace, ['orders:create', 'orders:read:own', 'orders:read:any']],
  ['billing', 'GST billing & dispatch', Receipt, BillingWorkspace, ['billing:read']],
  ['payments', 'Payments & receivables', Wallet, PaymentsWorkspace, ['billing:read']],
  ['masters', 'Master data', Boxes, MasterDataPage, ['masters:read']],
  ['units', 'Units & measurements', Cog, UnitsPage, ['units:read']],
  ['purchases', 'Purchases', ShoppingCart, PurchasesPage, ['purchases:read', 'purchases:create', 'purchases:receive']],
  ['inventory', 'Inventory', Boxes, InventoryWorkspace, ['inventory:read']],
  ['bom', 'BOM management', Cog, BomWorkspace, ['production:read', 'bom:manage']],
  ['production', 'Production runs', Cog, ProductionWorkspace, ['production:read', 'production:manage']],
  ['costing', 'Production costing', Calculator, CostingWorkspace, ['costing:read']],
  ['intelligence', 'Production intelligence', Activity, ProductionIntelligence, ['production:read', 'production:manage']],
  ['planning', 'Planning', CalendarClock, PlanningWorkspace, ['planning:read', 'planning:manage']],
  ['reports', 'Reports', BarChart3, Reports, ['reports:read']],
  ['audit', 'Audit trail', ShieldCheck, Audit, ['audit:read']],
  ['assistant', 'AI assistant', Sparkles, AssistantWorkspace, ['assistant:use']],
  ['benchmark', 'Benchmark', FlaskConical, Benchmark, ['benchmark:run']],
  ['users', 'Users & access', Users, UserManagement, ['users:manage']],
  ['settings', 'Settings', Settings, FactorySettingsPage, ['settings:read', 'settings:manage']],
];
const ROLE_LABELS: Record<string, string> = {
  salesman: 'Salesman', admin: 'Factory admin', production: 'Production', auditor: 'Auditor', owner: 'Owner',
};

export default function App() {
  const { toast, setToast } = useApp();
  const { user, loading, logout } = useAuth();
  const [page, setPage] = useState('overview');
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);
  useEffect(() => { const online=()=>setBrowserOnline(true); const offline=()=>setBrowserOnline(false); window.addEventListener('online',online); window.addEventListener('offline',offline); return()=>{window.removeEventListener('online',online);window.removeEventListener('offline',offline);}; }, []);

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-paper text-sm text-steel">Checking your ForgeIQ session…</div>;
  if (!user) return <LoginPage/>;
  if (user.mustChangePassword) return <ChangePasswordPage forced onDone={() => setShowPasswordChange(false)}/>;

  const items = NAV.filter((item) => item[4].some((permission) => user.permissions.includes(permission)) && (!user.offlineOnly || item[0] === 'orders'));
  const current = (user.offlineOnly ? items.find((item) => item[0] === 'orders') : items.find((item) => item[0] === page)) ?? items[0];
  const Page = current[3];

  if (showPasswordChange) return <ChangePasswordPage onDone={() => setShowPasswordChange(false)}/>;

  return <div className="flex min-h-screen flex-col md:flex-row">
    <aside className="bg-ink text-white md:w-60 md:shrink-0">
      <div className="flex items-center gap-2 px-4 py-4 text-xl font-extrabold"><Factory className="text-ember"/>ForgeIQ</div>
      <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
        {items.map(([key, label, Icon]) => <button key={key} onClick={() => { setPage(key); setToast(''); }} className={cn('flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm text-white/75 hover:bg-white/10', current[0] === key && 'bg-ember font-bold text-ink hover:bg-ember')}><Icon size={16}/>{label}</button>)}
      </nav>
    </aside>
    <main className="flex-1 p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{current[1]}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={cn('rounded px-2 py-0.5 text-xs', browserOnline && !user.offlineOnly ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900')}>{user.offlineOnly ? 'Offline session — orders only' : browserOnline ? 'Online' : 'Offline — orders queue locally'}</span>
          <div className="text-right"><div className="font-semibold text-ink">{user.fullName}</div><div className="text-xs text-steel">{user.roles.map((item) => ROLE_LABELS[item] ?? item).join(' · ')}</div></div>
          <button title="Change password" onClick={() => setShowPasswordChange(true)} className="rounded-md border border-ink/15 p-2 text-steel hover:bg-ink/5"><KeyRound size={16}/></button>
          <button title="Sign out" onClick={() => void logout()} className="rounded-md border border-ink/15 p-2 text-steel hover:bg-ink/5"><LogOut size={16}/></button>
        </div>
      </div>
      {user.offlineOnly && <div role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">You are using a cached salesman identity. You can save orders on this device, but no order is accepted until the server authenticates you and confirms synchronization.</div>}
      {toast && <div role="alert" className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">{toast}</div>}
      <Page/>
    </main>
  </div>;
}
