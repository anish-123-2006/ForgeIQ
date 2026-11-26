import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck, UserPlus, RefreshCw, Copy, Users, LockKeyhole } from 'lucide-react';
import { Button, Card, Badge, Input } from '../components/ui';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

const ROLE_LABELS: Record<string, string> = {
  salesman: 'Salesman', admin: 'Factory admin', production: 'Production supervisor', auditor: 'Accountant / auditor', owner: 'Owner',
};
const ALL_ROLES = ['salesman', 'admin', 'production', 'auditor', 'owner'];

interface ManagedUser {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
  permissions: string[];
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

interface AuditEvent {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try { await login(email, password); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return <main className="flex min-h-screen items-center justify-center bg-paper p-4">
    <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-xl md:grid-cols-2">
      <section className="flex flex-col justify-between bg-ink p-8 text-white md:p-10">
        <div><div className="mb-10 flex items-center gap-2 text-2xl font-extrabold"><ShieldCheck className="text-ember"/>ForgeIQ</div>
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-ember">Manufacturing intelligence</p>
          <h1 className="text-3xl font-extrabold leading-tight">One factory.<br/>One source of truth.</h1>
          <p className="mt-4 max-w-sm text-sm leading-6 text-white/70">Secure access to orders, production, inventory, accounts and audit evidence.</p>
        </div>
        <p className="mt-12 text-xs text-white/45">Manufacturing. Measured. Accounted.</p>
      </section>
      <section className="p-8 md:p-10">
        <div className="mb-7"><h2 className="text-2xl font-bold text-ink">Sign in to ForgeIQ</h2><p className="mt-1 text-sm text-steel">Use the account provided by your factory administrator.</p></div>
        <form onSubmit={submit} className="space-y-4">
          <Input label="Work email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@factory.com"/>
          <Input label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password"/>
          {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
          <Button type="submit" v="primary" className="w-full justify-center py-2.5" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</Button>
        </form>
        <div className="mt-6 flex gap-2 rounded-lg bg-paper p-3 text-xs leading-5 text-steel"><LockKeyhole size={16} className="mt-0.5 shrink-0"/>Passwords are verified by the ForgeIQ API. Access is granted from server-assigned roles and permissions, not from a role selector in the browser.</div>
      </section>
    </div>
  </main>;
}

export function ChangePasswordPage({ forced = false, onDone }: { forced?: boolean; onDone?: () => void }) {
  const { changePassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (next !== confirm) { setError('The new passwords do not match.'); return; }
    setBusy(true);
    try { await changePassword(current, next); setDone(true); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return <main className="flex min-h-screen items-center justify-center bg-paper p-4">
    <Card title={forced ? 'Set your new password' : 'Change password'} className="w-full max-w-lg">
      <div className="space-y-4">
        {forced && <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Your administrator issued a temporary password. Change it before accessing ForgeIQ.</div>}
        {done ? <div className="space-y-3"><Badge t="ok">Password updated</Badge><p className="text-sm text-steel">Your password has been changed and other active sessions have been revoked.</p><Button v="primary" onClick={onDone}>Continue to ForgeIQ</Button></div> :
          <form onSubmit={submit} className="space-y-3">
            <Input label="Current / temporary password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required/>
            <Input label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={12}/>
            <Input label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={12}/>
            <p className="text-xs text-steel">Use at least 12 characters, including letters and numbers.</p>
            {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
            <div className="flex flex-wrap gap-2"><Button v="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</Button>{!forced && <Button type="button" v="ghost" onClick={() => void logout()}>Sign out</Button>}</div>
          </form>}
      </div>
    </Card>
  </main>;
}

export function UserManagement() {
  const { user } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [newRoles, setNewRoles] = useState<string[]>(['salesman']);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string[]>>({});
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [temporaryPasswordFor, setTemporaryPasswordFor] = useState('');
  const [busy, setBusy] = useState(false);

  const assignableRoles = useMemo(() => user?.roles.includes('owner') ? ALL_ROLES : ALL_ROLES.filter((role) => !['admin', 'owner'].includes(role)), [user]);

  const reload = async () => {
    setLoading(true); setError('');
    try {
      const result = await apiRequest<{ users: ManagedUser[] }>('/admin/users');
      setUsers(result.users);
      setRoleDrafts(Object.fromEntries(result.users.map((item) => [item.id, item.roles])));
    } catch (err) { setError((err as Error).message); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);

  const createUser = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setTemporaryPassword('');
    try {
      const result = await apiRequest<{ user: ManagedUser; temporaryPassword: string }>('/admin/users', {
        method: 'POST', body: JSON.stringify({ fullName, email, roles: newRoles }),
      });
      setTemporaryPassword(result.temporaryPassword);
      setTemporaryPasswordFor(result.user.fullName);
      setFullName(''); setEmail(''); setNewRoles(['salesman']);
      await reload();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const saveRoles = async (target: ManagedUser) => {
    setBusy(true); setError('');
    try {
      await apiRequest(`/admin/users/${target.id}`, { method: 'PATCH', body: JSON.stringify({ roles: roleDrafts[target.id] ?? target.roles }) });
      await reload();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const toggleActive = async (target: ManagedUser) => {
    setBusy(true); setError('');
    try {
      await apiRequest(`/admin/users/${target.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !target.isActive }) });
      await reload();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const resetPassword = async (target: ManagedUser) => {
    setBusy(true); setError(''); setTemporaryPassword('');
    try {
      const result = await apiRequest<{ temporaryPassword: string }>(`/admin/users/${target.id}/reset-password`, { method: 'POST' });
      setTemporaryPassword(result.temporaryPassword);
      setTemporaryPasswordFor(target.fullName);
      await reload();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const toggleRole = (role: string, selected: string[], setter: (value: string[]) => void) => {
    setter(selected.includes(role) ? selected.filter((item) => item !== role) : [...selected, role]);
  };

  return <div className="space-y-4">
    <Card title="Create user account">
      <form onSubmit={createUser} className="grid gap-3 md:grid-cols-2">
        <Input label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2}/>
        <Input label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required/>
        <div className="md:col-span-2"><div className="mb-2 text-sm font-medium text-ink">Assign roles</div><div className="flex flex-wrap gap-x-4 gap-y-2">{assignableRoles.map((role) => <label key={role} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newRoles.includes(role)} onChange={() => toggleRole(role, newRoles, setNewRoles)}/>{ROLE_LABELS[role]}</label>)}</div></div>
        <div className="flex items-center justify-between gap-3 md:col-span-2"><p className="text-xs text-steel">ForgeIQ generates a one-time temporary password. The new user must change it at first sign-in.</p><Button type="submit" v="primary" disabled={busy || !newRoles.length}><UserPlus size={15}/> Create account</Button></div>
      </form>
    </Card>

    {temporaryPassword && <Card title="Temporary password — copy and share securely"><div className="space-y-2"><Badge t="warn">Shown once in this session</Badge><p className="text-sm text-steel">For {temporaryPasswordFor}. Ask the user to change it immediately after signing in.</p><div className="flex flex-wrap items-center gap-2"><code className="rounded bg-paper px-3 py-2 text-sm">{temporaryPassword}</code><Button v="ghost" onClick={() => void navigator.clipboard?.writeText(temporaryPassword)}><Copy size={14}/> Copy</Button><Button v="ghost" onClick={() => setTemporaryPassword('')}>Hide</Button></div></div></Card>}

    <Card title="User accounts" right={<Button v="ghost" onClick={() => void reload()}><RefreshCw size={14}/> Refresh</Button>}>
      {error && <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
      {loading ? <p className="text-sm text-steel">Loading user accounts…</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="text-left text-steel"><th className="py-2 pr-3">User</th><th className="py-2 pr-3">Roles</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Last login</th><th className="py-2">Actions</th></tr></thead><tbody>
        {users.map((item) => <tr key={item.id} className="border-t border-ink/10 align-top"><td className="py-3 pr-3"><div className="font-semibold">{item.fullName}</div><div className="text-xs text-steel">{item.email}</div>{item.mustChangePassword && <div className="mt-1"><Badge t="warn">Password change required</Badge></div>}</td>
          <td className="py-3 pr-3"><div className="flex max-w-[270px] flex-wrap gap-1">{item.roles.map((role) => <Badge key={role}>{ROLE_LABELS[role] ?? role}</Badge>)}</div><details className="mt-2"><summary className="cursor-pointer text-xs text-steel">Edit roles</summary><div className="mt-2 space-y-2">{assignableRoles.map((role) => <label key={role} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={(roleDrafts[item.id] ?? item.roles).includes(role)} onChange={() => setRoleDrafts((old) => ({ ...old, [item.id]: (old[item.id] ?? item.roles).includes(role) ? (old[item.id] ?? item.roles).filter((r) => r !== role) : [...(old[item.id] ?? item.roles), role] }))}/>{ROLE_LABELS[role]}</label>)}<Button v="ghost" disabled={busy || !(roleDrafts[item.id] ?? item.roles).length} onClick={() => void saveRoles(item)}>Save roles</Button></div></details></td>
          <td className="py-3 pr-3"><Badge t={item.isActive ? 'ok' : 'bad'}>{item.isActive ? 'Active' : 'Inactive'}</Badge></td>
          <td className="py-3 pr-3 text-xs text-steel">{item.lastLoginAt ? new Date(item.lastLoginAt).toLocaleString() : 'Never'}</td>
          <td className="py-3"><div className="flex flex-wrap gap-1"><Button v="ghost" disabled={busy || item.id === user?.id} onClick={() => void resetPassword(item)}><KeyRound size={13}/> Reset password</Button><Button v="ghost" disabled={busy || item.id === user?.id} onClick={() => void toggleActive(item)}>{item.isActive ? 'Deactivate' : 'Activate'}</Button></div></td>
        </tr>)}
      </tbody></table>{!users.length && <p className="py-6 text-center text-sm text-steel">No user accounts found.</p>}</div>}
    </Card>

    <Card title="Role boundaries">
      <div className="grid gap-3 md:grid-cols-2">{ALL_ROLES.map((role) => <div key={role} className="rounded-lg border border-ink/10 p-3"><div className="mb-1 flex items-center gap-2"><Users size={15} className="text-steel"/><span className="font-semibold">{ROLE_LABELS[role]}</span></div><p className="text-xs leading-5 text-steel">{role === 'salesman' ? 'Creates orders and reads own permitted orders only.' : role === 'admin' ? 'Processes sales, billing, purchases and operational user accounts.' : role === 'production' ? 'Manages BOM, material and production workflows.' : role === 'auditor' ? 'Read-only access to reports and audit evidence.' : 'Broad read access plus factory configuration and account administration.'}</p></div>)}</div>
      <p className="mt-3 text-xs text-steel">A factory admin cannot assign administrator or owner privileges. Only an existing owner can grant elevated access. Accounts are deactivated rather than deleted so their history remains available.</p>
    </Card>
  </div>;
}

export function SecurityAuditEvents() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true); setError('');
    try { const result = await apiRequest<{ events: AuditEvent[] }>('/audit-events'); setEvents(result.events); }
    catch (err) { setError((err as Error).message); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  return <Card title="Server security audit events" right={<Button v="ghost" onClick={() => void load()}><RefreshCw size={14}/> Refresh</Button>}>
    {error && <p className="text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm text-steel">Loading security events…</p> : <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="text-left text-steel"><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Actor</th><th className="py-2 pr-3">Action</th><th className="py-2">Target</th></tr></thead><tbody>{events.map((event) => <tr key={event.id} className="border-t border-ink/10"><td className="py-2 pr-3 text-xs">{new Date(event.createdAt).toLocaleString()}</td><td className="py-2 pr-3 text-xs">{event.actorName ? `${event.actorName} (${event.actorEmail})` : 'Unknown / unauthenticated'}</td><td className="py-2 pr-3"><Badge t={event.action.includes('failed') ? 'bad' : 'info'}>{event.action}</Badge></td><td className="py-2 text-xs">{event.targetType}{event.targetId ? ` · ${event.targetId}` : ''}</td></tr>)}</tbody></table>{!events.length && <p className="py-5 text-sm text-steel">No server security events yet.</p>}</div>}
  </Card>;
}
