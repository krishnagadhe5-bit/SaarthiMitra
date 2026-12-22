import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { api } from '../api/endpoints';
import { useAuth } from './AuthContext';
import { translate, type TKey } from '../i18n';
import { LangProvider } from '../i18n/LangContext';
import { tx as translatePhrase } from '../i18n/phrases';
import { setAlertLanguage } from '../components/T';
import { getJson, setJson, KEYS } from '../services/storage';
import { getCurrentLocation, getPermissionState, distanceKm, type PermissionState, type LocationOptions } from '../services/location';
import { flushQueue, getQueue, subscribeQueue, type QueuedAction, runOrQueue } from '../services/offlineQueue';
import { LOCAL_MODE } from '../local/config';
import { hasRetryable, listPending, retryPending, subscribePending, type PendingEmergency } from '../services/emergency';
import type { Lang, LocationPayload, SafetyZone, ServerConfig } from '../types';

export interface FatigueState {
  tripStartedAt: string | null;
  lastBreakAt: string | null;
  intervalMin: number;
}

export interface SafetyAlert {
  zone: SafetyZone;
  distanceM: number;
}

interface AppState_ {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: TKey) => string;
  /** Translate an English phrase into the selected language (see i18n/phrases.ts). */
  tx: (text: string) => string;
  isOnline: boolean;
  serverConfig: ServerConfig | null;
  location: LocationPayload | null;
  locationUpdatedAt: string | null;
  locationPermission: PermissionState;
  gpsEnabled: boolean;
  locationError: string | null;
  locating: boolean;
  refreshLocation: (ask?: boolean, opts?: LocationOptions) => Promise<LocationPayload | null>;
  /** The driver picked a place by hand (GPS unavailable or denied). Marked source: 'MANUAL'. */
  setManualLocation: (l: LocationPayload) => void;
  unread: number;
  refreshUnread: () => Promise<void>;
  queue: QueuedAction[];
  pendingEmergencies: PendingEmergency[];
  safetyZones: SafetyZone[];
  safetyAlerts: SafetyAlert[];
  fatigue: FatigueState;
  setFatigue: (f: FatigueState) => void;
}

const Ctx = createContext<AppState_ | null>(null);

const DEFAULT_FATIGUE: FatigueState = { tripStartedAt: null, lastBreakAt: null, intervalMin: 120 };

function isNightNow(start: number | null, end: number | null) {
  if (start == null || end == null) return true;
  const h = new Date().getHours();
  return start > end ? h >= start || h < end : h >= start && h < end;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { status, profile } = useAuth();
  const [lang, setLangState] = useState<Lang>('en');
  const langSetLocally = useRef(false);
  const [isOnline, setOnline] = useState(true);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [location, setLocation] = useState<LocationPayload | null>(null);
  const [locationUpdatedAt, setLocationUpdatedAt] = useState<string | null>(null);
  const [locationPermission, setPermission] = useState<PermissionState>('unknown');
  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [unread, setUnread] = useState(0);
  const [queue, setQueue] = useState<QueuedAction[]>([]);
  const [pendingEmergencies, setPendingEmergencies] = useState<PendingEmergency[]>([]);
  const [safetyZones, setSafetyZones] = useState<SafetyZone[]>([]);
  const [fatigue, setFatigueState] = useState<FatigueState>(DEFAULT_FATIGUE);
  const [, setTick] = useState(0);

  // Language: local choice wins, else the profile's preferred language.
  useEffect(() => {
    getJson<Lang | null>(KEYS.lang, null).then((l) => {
      if (l) {
        langSetLocally.current = true;
        setLangState(l);
      }
    });
    getJson<FatigueState>(KEYS.fatigue, DEFAULT_FATIGUE).then(setFatigueState);
    getJson<LocationPayload | null>(KEYS.lastLocation, null).then((l) => l && setLocation((cur) => cur ?? l));
    getPermissionState().then(setPermission);
  }, []);
  useEffect(() => {
    if (profile?.preferredLanguage && !langSetLocally.current) setLangState(profile.preferredLanguage);
  }, [profile?.preferredLanguage]);

  const setLang = useCallback((l: Lang) => {
    langSetLocally.current = true;
    setLangState(l);
    setJson(KEYS.lang, l);
    if (status === 'signedIn') runOrQueue('Update language', 'PUT', '/drivers/me', { preferredLanguage: l }).catch(() => {});
  }, [status]);

  const t = useCallback((k: TKey) => translate(lang, k), [lang]);
  const tx = useCallback((text: string) => translatePhrase(lang, text), [lang]);
  useEffect(() => {
    setAlertLanguage(lang);
  }, [lang]);

  // Network status
  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => {
      setOnline(!!s.isConnected && s.isInternetReachable !== false);
    });
    return () => unsub();
  }, []);

  // Server config (labels for DEV/DEMO features)
  useEffect(() => {
    if (isOnline) api.config().then(setServerConfig).catch(() => {});
  }, [isOnline]);

  useEffect(() => subscribeQueue(setQueue), []);
  useEffect(() => subscribePending(setPendingEmergencies), []);
  // Logging out or in can delete saved data; reload the screen state so the next driver does not see the last driver's banners.
  useEffect(() => {
    listPending().then(setPendingEmergencies);
    if (status !== 'signedOut') return;
    getQueue().then(setQueue);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset in-memory state when the session ends
    setUnread(0);
    setSafetyZones([]);
  }, [status]);

  const refreshUnread = useCallback(async () => {
    if (status !== 'signedIn') return;
    try {
      const n = await api.notifications();
      setUnread(n.unread);
      setJson(KEYS.notificationsCache, n);
    } catch {
      /* offline – keep last count */
    }
  }, [status]);

  const loadZones = useCallback(async (loc: LocationPayload) => {
    try {
      const zones = await api.safetyZones({ lat: loc.lat, lng: loc.lng });
      setSafetyZones(zones);
      setJson(KEYS.zonesCache, zones);
    } catch {
      setSafetyZones(await getJson<SafetyZone[]>(KEYS.zonesCache, []));
    }
  }, []);

  const refreshLocation = useCallback(async (ask = true, opts?: LocationOptions) => {
    setLocating(true);
    try {
      const r = await getCurrentLocation(ask, opts);
      setPermission(r.permission);
      setGpsEnabled(r.gpsEnabled);
      setLocationError(r.error ?? null);
      if (r.payload) {
        setLocation(r.payload);
        // The time of the GPS fix itself (a last-known fix is older than "now").
        setLocationUpdatedAt(new Date(r.fixedAt ?? Date.now()).toISOString());
        setJson(KEYS.lastLocation, r.payload);
        if (status === 'signedIn') loadZones(r.payload);
      }
      return r.payload;
    } finally {
      setLocating(false);
    }
  }, [status, loadZones]);

  const setManualLocation = useCallback((payload: LocationPayload) => {
    setLocation(payload);
    setLocationUpdatedAt(new Date().toISOString());
    setLocationError(null);
    setJson(KEYS.lastLocation, payload);
    if (status === 'signedIn') loadZones(payload);
  }, [status, loadZones]);

  // When signed in: get location (without forcing a prompt), refresh counts, flush queue.
  useEffect(() => {
    if (status !== 'signedIn') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads GPS once after sign-in; only the "locating" spinner is set before the async read
    refreshLocation(false);
    refreshUnread();
    const id = setInterval(refreshUnread, 30000);
    return () => clearInterval(id);
  }, [status, refreshLocation, refreshUnread]);

  // Sync when connectivity returns or app comes to foreground.
  useEffect(() => {
    if (status !== 'signedIn' || !isOnline) return;
    retryPending().catch(() => {});
    flushQueue().catch(() => {});
  }, [status, isOnline]);
  // With internet but a server problem nothing above fires again, so an unsent SOS is tried every 20 seconds.
  const keepTrying = !LOCAL_MODE && status === 'signedIn' && isOnline && hasRetryable(pendingEmergencies);
  useEffect(() => {
    if (!keepTrying) return undefined;
    const id = setInterval(() => { retryPending().catch(() => {}); }, 20000);
    return () => clearInterval(id);
  }, [keepTrying]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && status === 'signedIn') {
        refreshUnread();
        retryPending().catch(() => {});
        flushQueue().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [status, refreshUnread]);

  // Re-render every minute for fatigue and night-zone time checks.
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 60000);
    return () => clearInterval(id);
  }, []);

  const setFatigue = useCallback((f: FatigueState) => {
    setFatigueState(f);
    setJson(KEYS.fatigue, f);
  }, []);

  // Geofence check (foreground). Only uses a real GPS fix with acceptable accuracy to avoid false alerts.
  const safetyAlerts = useMemo<SafetyAlert[]>(() => {
    if (!location || location.source !== 'GPS') return [];
    if (location.accuracy != null && location.accuracy > 500) return [];
    return safetyZones
      .map((zone) => ({ zone, distanceM: distanceKm(location, zone.center) * 1000 }))
      .filter(({ zone, distanceM }) => distanceM <= zone.radiusM && (zone.type !== 'NIGHT_RISK' || isNightNow(zone.nightStartHour, zone.nightEndHour)));
  }, [location, safetyZones]);

  const value: AppState_ = {
    lang, setLang, t, tx, isOnline, serverConfig, location, locationUpdatedAt, locationPermission, gpsEnabled, locationError, locating,
    refreshLocation, setManualLocation, unread, refreshUnread, queue, pendingEmergencies, safetyZones, safetyAlerts, fatigue, setFatigue,
  };
  return (
    <LangProvider lang={lang}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </LangProvider>
  );
}

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
