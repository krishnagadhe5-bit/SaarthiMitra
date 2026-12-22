import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import { ApiError, setSessionExpiredHandler } from '../api/client';
import { tokenStore, getJson, setJson, KEYS, claimUnsentSos, clearUserData } from '../services/storage';
import type { AuthTokens, DriverProfile } from '../types';
import { disablePush, enablePush } from '../../push/push';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  profile: DriverProfile | null;
  /** true when profile comes from the phone cache because the server could not be reached */
  profileFromCache: boolean;
  /** true right after registration, so onboarding (licence + truck) is shown first */
  isNewUser: boolean;
  signIn: (tokens: AuthTokens, isNewUser?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<DriverProfile | null>;
  setProfile: (p: DriverProfile) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [profile, setProfileState] = useState<DriverProfile | null>(null);
  const [profileFromCache, setFromCache] = useState(false);
  const [isNewUser, setIsNewUser] = useState(false);

  const setProfile = useCallback((p: DriverProfile) => {
    setProfileState(p);
    setFromCache(false);
    setJson(KEYS.profileCache, p);
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const p = await api.me();
      setProfile(p);
      return p;
    } catch (e) {
      if (e instanceof ApiError && e.isNetworkError) {
        const cached = await getJson<DriverProfile | null>(KEYS.profileCache, null);
        if (cached) {
          setProfileState(cached);
          setFromCache(true);
        }
        return cached;
      }
      throw e;
    }
  }, [setProfile]);

  const signOutLocal = useCallback(async (expired = false) => {
    await tokenStore.clear();
    await clearUserData({ keepUnsentSos: expired });
    setProfileState(null);
    setStatus('signedOut');
  }, []);

  // Restore persistent session on app start.
  useEffect(() => {
    setSessionExpiredHandler(() => {
      signOutLocal(true);
    });
    (async () => {
      const tokens = await tokenStore.get();
      if (!tokens) {
        setStatus('signedOut');
        return;
      }
      try {
        const p = await refreshProfile();
        setStatus(p ? 'signedIn' : 'signedOut');
      } catch {
        // 401 handled by session-expired handler; other errors: stay signed in with cache if present.
        const cached = await getJson<DriverProfile | null>(KEYS.profileCache, null);
        if (cached) {
          setProfileState(cached);
          setFromCache(true);
          setStatus('signedIn');
        } else setStatus('signedOut');
      }
    })();
    return () => setSessionExpiredHandler(null);
  }, [refreshProfile, signOutLocal]);

  const signIn = useCallback(async (tokens: AuthTokens, newUser = false) => {
    await tokenStore.set(tokens);
    const p = await refreshProfile();
    if (p) await claimUnsentSos(p.id);
    setIsNewUser(newUser);
    setStatus('signedIn');
  }, [refreshProfile]);

  // Register this phone for the signed-in driver's notifications (request updates). Android's permission
  // dialog is shown once; if the driver refuses, updates still appear inside the app.
  useEffect(() => {
    if (status === 'signedIn') enablePush('driver', api.registerPush, { ask: true }).catch(() => undefined);
  }, [status]);

  const signOut = useCallback(async () => {
    // The phone is unregistered first: that call needs the session that logout ends.
    await disablePush('driver', api.unregisterPush);
    try {
      await api.logout();
    } catch {
      /* still sign out locally */
    }
    await signOutLocal();
  }, [signOutLocal]);

  const value = useMemo(() => ({ status, profile, profileFromCache, isNewUser, signIn, signOut, refreshProfile, setProfile }),
    [status, profile, profileFromCache, isNewUser, signIn, signOut, refreshProfile, setProfile]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
