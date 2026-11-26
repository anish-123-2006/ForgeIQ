import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, apiRequest } from './api';
import { clearCachedOrderOptions } from './offline-orders';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  /** Local-only cached identity used only to queue salesman orders while offline. */
  offlineOnly?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const OFFLINE_IDENTITY_KEY = 'forgeiq.salesman.offline-identity.v1';

function isEligibleOfflineSalesman(user: AuthUser) {
  return !user.mustChangePassword && user.permissions.includes('orders:create') &&
    user.permissions.includes('orders:read:own') && !user.permissions.includes('orders:read:any');
}

function saveOfflineIdentity(user: AuthUser) {
  try {
    if (!isEligibleOfflineSalesman(user)) {
      localStorage.removeItem(OFFLINE_IDENTITY_KEY);
      return;
    }
    // This is a UI-only snapshot, not a credential or authorization token.
    // Every queued order is re-authenticated and re-authorized by the API at sync time.
    const { id, fullName, email, roles, permissions, mustChangePassword, lastLoginAt } = user;
    localStorage.setItem(OFFLINE_IDENTITY_KEY, JSON.stringify({ id, fullName, email, roles, permissions, mustChangePassword, lastLoginAt }));
  } catch { /* Local storage may be disabled or full. */ }
}

function clearOfflineIdentity() {
  try { localStorage.removeItem(OFFLINE_IDENTITY_KEY); } catch { /* Storage may be unavailable. */ }
}

function readOfflineIdentity(): AuthUser | null {
  try {
    const raw = localStorage.getItem(OFFLINE_IDENTITY_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<AuthUser>;
    if (typeof value.id !== 'string' || typeof value.fullName !== 'string' || typeof value.email !== 'string' ||
        !Array.isArray(value.roles) || !Array.isArray(value.permissions) || value.mustChangePassword !== false) return null;
    const cached: AuthUser = { id: value.id, fullName: value.fullName, email: value.email,
      roles: value.roles.filter((entry): entry is string => typeof entry === 'string'),
      permissions: value.permissions.filter((entry): entry is string => typeof entry === 'string'),
      mustChangePassword: false, lastLoginAt: typeof value.lastLoginAt === 'string' ? value.lastLoginAt : null, offlineOnly: true };
    return isEligibleOfflineSalesman(cached) ? cached : null;
  } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const response = await apiRequest<{ user: AuthUser }>('/auth/me');
      const authenticatedUser = { ...response.user, offlineOnly: false };
      saveOfflineIdentity(authenticatedUser);
      setUser(authenticatedUser);
      return authenticatedUser;
    } catch (error) {
      // A cached salesman identity is only a local UI affordance to create an
      // IndexedDB draft. It cannot access protected APIs and cannot sync orders.
      // Do not use it after an explicit 401 (expired/revoked server session).
      const cached = error instanceof ApiError && error.status === 401 ? null : readOfflineIdentity();
      if (cached) {
        setUser(cached);
        return cached;
      }
      if (error instanceof ApiError && error.status === 401) clearOfflineIdentity();
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    const handleSessionExpired = () => { clearOfflineIdentity(); setUser(null); };
    const handleOnline = () => { void refreshUser(); };
    window.addEventListener('forgeiq:session-expired', handleSessionExpired);
    window.addEventListener('online', handleOnline);
    return () => { window.removeEventListener('forgeiq:session-expired', handleSessionExpired); window.removeEventListener('online', handleOnline); };
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const response = await apiRequest<{ user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    const authenticatedUser = { ...response.user, offlineOnly: false };
    saveOfflineIdentity(authenticatedUser);
    setUser(authenticatedUser);
    return authenticatedUser;
  }, []);

  const logout = useCallback(async () => {
    const actorId = user?.id;
    try { await apiRequest<void>('/auth/logout', { method: 'POST' }); }
    finally {
      setUser(null);
      clearOfflineIdentity();
      if (actorId) { try { await clearCachedOrderOptions(actorId); } catch { /* Offline storage may be unavailable. */ } }
    }
  }, [user?.id]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const response = await apiRequest<{ user: AuthUser }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const authenticatedUser = { ...response.user, offlineOnly: false };
    saveOfflineIdentity(authenticatedUser);
    setUser(authenticatedUser);
    return authenticatedUser;
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    login,
    logout,
    refreshUser,
    changePassword,
    can: (permission) => user?.permissions.includes(permission) ?? false,
  }), [user, loading, login, logout, refreshUser, changePassword]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
