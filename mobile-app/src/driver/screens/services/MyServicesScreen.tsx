import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, font, radius, spacing } from '../../constants/theme';
import { EmptyState, ErrorState, Loader, Notice, Screen } from '../../components/ui';
import { ServiceRequestCard } from '../../components/cards';
import { PendingRequestCard } from '../../components/PendingRequests';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { usePendingActions } from '../../hooks/usePendingActions';
import { useNow } from '../../hooks/useNow';
import { getJson, setJson, KEYS } from '../../services/storage';
import type { ServiceSummary } from '../../types';
import type { MainStackParams, TabParams } from '../../navigation/types';

type Tab = 'active' | 'pending' | 'completed' | 'cancelled' | 'history';
const TABS: { value: Tab; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'history', label: 'History' },
];
const EMPTY: Record<Tab, string> = {
  active: 'No request is being handled right now.',
  pending: 'No request is waiting.',
  completed: 'Completed services will appear here.',
  cancelled: 'Cancelled, rejected or expired requests appear here.',
  history: 'Your past service records will appear here.',
};

type TypeFilter = 'ALL' | 'BREAKDOWN' | 'TYRE' | 'MECHANIC';
type StatusFilter = 'ALL' | 'COMPLETED' | 'CANCELLED' | 'OPEN';
type DateFilter = 'ALL' | '7' | '30';
const TYPES: { value: TypeFilter; label: string }[] = [
  { value: 'ALL', label: 'All types' }, { value: 'BREAKDOWN', label: 'Emergency SOS' }, { value: 'TYRE', label: 'Tyre Burst' }, { value: 'MECHANIC', label: 'Mechanic' },
];
const STATUSES: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'Any status' }, { value: 'OPEN', label: 'In progress' }, { value: 'COMPLETED', label: 'Completed' }, { value: 'CANCELLED', label: 'Cancelled' },
];
const DATES: { value: DateFilter; label: string }[] = [
  { value: 'ALL', label: 'Any date' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' },
];
const CANCELLED = ['CANCELLED', 'REJECTED', 'EXPIRED'];

function Pills<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: spacing.lg }} style={{ flexGrow: 0 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[st.pill, on && st.pillOn]}>
            <Text style={[st.pillText, on && { fontWeight: '800', color: colors.onPrimary }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function MyServicesScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParams>>();
  const route = useRoute<RouteProp<TabParams, 'Services'>>();
  const requestedTab = route.params?.tab;
  const { pendingEmergencies } = useApp();
  const [tab, setTab] = useState<Tab>('active');
  const [items, setItems] = useState<ServiceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [typeF, setTypeF] = useState<TypeFilter>('ALL');
  const [statusF, setStatusF] = useState<StatusFilter>('ALL');
  const [dateF, setDateF] = useState<DateFilter>('ALL');
  const now = useNow();

  const load = useCallback(async (t: Tab) => {
    setError(null);
    const bucket = t === 'history' ? 'all' : t;
    try {
      const r = await api.history(bucket);
      setItems(r);
      setCached(false);
      setJson(KEYS.historyCache(bucket), r);
    } catch (e) {
      if (isNetworkError(e)) {
        setItems(await getJson<ServiceSummary[]>(KEYS.historyCache(bucket), []));
        setCached(true);
      } else setError(errorMessage(e));
    }
  }, []);

  // Opened with { tab: 'history' } (Profile → Service History): switch tab once, then forget the request.
  useFocusEffect(useCallback(() => {
    if (!requestedTab) return;
    setItems(null);
    setTab(requestedTab);
    navigation.setParams({ tab: undefined } as never);
  }, [requestedTab, navigation]));

  useFocusEffect(useCallback(() => {
    load(tab);
  }, [load, tab]));

  const { actionsFor } = usePendingActions((r) => navigation.navigate('RequestDetail', { id: r.id }));

  const shown = useMemo(() => {
    let list = items ?? [];
    if (tab !== 'history') return list;
    if (typeF !== 'ALL') list = list.filter((x) => x.type === typeF);
    if (statusF === 'COMPLETED') list = list.filter((x) => x.status === 'SERVICE_COMPLETED');
    else if (statusF === 'CANCELLED') list = list.filter((x) => CANCELLED.includes(x.status));
    else if (statusF === 'OPEN') list = list.filter((x) => x.status !== 'SERVICE_COMPLETED' && !CANCELLED.includes(x.status));
    if (dateF !== 'ALL') {
      const from = now - Number(dateF) * 86400000;
      list = list.filter((x) => Date.parse(x.createdAt) >= from);
    }
    return list;
  }, [items, tab, typeF, statusF, dateF, now]);

  const localPending = tab === 'pending' ? pendingEmergencies : [];
  const empty = tab === 'pending' ? shown.length === 0 && localPending.length === 0 : shown.length === 0;
  const tabs = TABS.map((x) => (x.value === 'pending' && pendingEmergencies.length ? { ...x, label: `${x.label} (${pendingEmergencies.length})` } : x));

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(tab); setRefreshing(false); }}>
      <Pills options={tabs} value={tab} onChange={(v) => { if (v === tab) return; /* QA BUG-5: re-tapping the open tab left an endless spinner */ setItems(null); setTab(v); }} />
      {tab === 'history' ? (
        <View style={{ gap: 8, marginTop: spacing.sm }}>
          <Pills options={TYPES} value={typeF} onChange={setTypeF} />
          <Pills options={STATUSES} value={statusF} onChange={setStatusF} />
          <Pills options={DATES} value={dateF} onChange={setDateF} />
        </View>
      ) : null}
      <View style={{ height: spacing.md }} />
      {cached ? <Notice tone="warning" text="Offline – showing saved list." /> : null}
      {localPending.map((p) => <PendingRequestCard key={p.localId} p={p} actions={actionsFor(p)} />)}
      {error ? <ErrorState text={error} onRetry={() => load(tab)} />
        : !items ? (localPending.length ? null : <Loader />)
          : empty ? <EmptyState title="Nothing here" text={EMPTY[tab]} />
            : shown.map((it) => <ServiceRequestCard key={it.id} item={it} onPress={() => navigation.navigate('RequestDetail', { id: it.id })} />)}
    </Screen>
  );
}

const st = StyleSheet.create({
  pill: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: font.small, fontWeight: '600', color: colors.text },
});
