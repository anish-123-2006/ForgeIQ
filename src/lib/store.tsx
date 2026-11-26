import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { S, Role, seed } from './domain';
import { useAuth } from './auth';

type ActionPermission = Record<string, string>;
const ACTION_PERMISSION: ActionPermission = {
  order: 'orders:create',
  process: 'orders:approve',
  purchase: 'purchases:receive',
  run: 'production:post',
  pay: 'payments:create',
  overhead: 'production:manage',
  settings: 'settings:manage',
  reason: 'production:investigate',
  ack: 'production:review',
};
const ROLE_PRIORITY: Role[] = ['owner', 'admin', 'production', 'auditor', 'salesman'];

interface Ctx {
  s: S;
  role: Role;
  can: (action: string) => boolean;
  run: (f: (s: S) => S) => string | null;
  replace: (s: S) => void;
  toast: string;
  setToast: (t: string) => void;
}
const C = createContext<Ctx | null>(null);
export const useApp = () => {
  const value = useContext(C);
  if (!value) throw new Error('useApp must be used inside Provider.');
  return value;
};

/**
 * Temporary frontend business-state provider. Module 01 authentication is now
 * server-backed; this provider uses the server-issued permissions for UI gating.
 * Domain mutations remain local until their API modules are implemented.
 */
export function Provider({ children }: { children: ReactNode }) {
  const { user, can: hasPermission } = useAuth();
  const [s, setS] = useState<S>(seed);
  const [toast, setToast] = useState('');
  const [stateOwner, setStateOwner] = useState<string | null>(null);
  useEffect(() => {
    const nextOwner = user?.id ?? null;
    if (stateOwner !== nextOwner) { setS(seed()); setStateOwner(nextOwner); setToast(''); }
  }, [user?.id, stateOwner]);
  const role = ROLE_PRIORITY.find((candidate) => user?.roles.includes(candidate)) ?? 'salesman';

  const run = (f: (s: S) => S) => {
    try {
      setS(f(s));
      setToast('');
      return null;
    } catch (error) {
      const message = (error as Error).message;
      setToast(message);
      return message;
    }
  };

  return <C.Provider value={{
    s,
    role,
    can: (action) => hasPermission(ACTION_PERMISSION[action] ?? action),
    run,
    replace: setS,
    toast,
    setToast,
  }}>{children}</C.Provider>;
}
