import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import type { Meta, Permission, Staff } from '../lib/types';

interface AuthValue {
  staff: Staff | null;
  meta: Meta | null;
  status: 'loading' | 'authenticated' | 'anonymous';
  sessionExpired: boolean;
  /** True after a deliberate sign-out (so we don't offer a 'continue where you left off' link). */
  signedOut: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  logout: () => Promise<void>;
  can: (...perms: Permission[]) => boolean;
  refreshMeta: () => void;
  /** Re-read the signed-in staff member (e.g. after a password change). */
  refreshStaff: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [status, setStatus] = useState<AuthValue['status']>('loading');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const loadMeta = useCallback(() => {
    api<Meta>('/meta').then(setMeta).catch(() => { /* non-critical */ });
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const { staff } = await api<{ staff: Staff }>('/auth/me');
      setStaff(staff);
      setStatus('authenticated');
      loadMeta();
    } catch (e) {
      setStaff(null);
      setStatus('anonymous');
      if (!(e instanceof ApiError) || e.status !== 401) console.error(e);
    }
  }, [loadMeta]);

  useEffect(() => { void loadMe(); }, [loadMe]);

  // Any API call that comes back 401 means the server ended the session.
  useEffect(() => {
    const onUnauthorized = () => {
      setStaff((prev) => {
        if (prev) setSessionExpired(true);
        return null;
      });
      setStatus('anonymous');
    };
    window.addEventListener('sm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sm:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string, remember: boolean) => {
    await api('/auth/login', { method: 'POST', body: { email, password, remember } });
    setSessionExpired(false);
    setSignedOut(false);
    await loadMe();
  }, [loadMe]);

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }); } finally {
      setSignedOut(true);
      setStaff(null);
      setMeta(null);
      setStatus('anonymous');
    }
  }, []);

  const value = useMemo<AuthValue>(() => ({
    staff, meta, status, sessionExpired, signedOut, login, logout,
    can: (...perms) => !!staff && perms.every((p) => staff.permissions.includes(p)),
    refreshMeta: loadMeta,
    refreshStaff: loadMe,
  }), [staff, meta, status, sessionExpired, signedOut, login, logout, loadMeta, loadMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
