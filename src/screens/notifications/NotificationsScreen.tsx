import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Button, EmptyState, ErrorState, Loader, Notice, Screen } from '../../components/ui';
import { NotificationCard } from '../../components/cards';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { runOrQueue } from '../../services/offlineQueue';
import { getJson, KEYS } from '../../services/storage';
import type { AppNotification } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function NotificationsScreen({ navigation }: MainScreen<'Notifications'>) {
  const { refreshUnread, serverConfig } = useApp();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cached, setCached] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.notifications();
      setItems(r.items);
      setCached(false);
      setError(null);
    } catch (e) {
      if (isNetworkError(e)) {
        const c = await getJson<{ items: AppNotification[] } | null>(KEYS.notificationsCache, null);
        setItems(c?.items ?? []);
        setCached(true);
      } else setError(errorMessage(e));
    }
  }, []);
  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const open = async (n: AppNotification) => {
    if (!n.isRead) {
      setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)) ?? null);
      runOrQueue('Mark notification read', 'PATCH', `/notifications/${n.id}/read`).then(refreshUnread).catch(() => {});
    }
    if (n.requestId) navigation.navigate('RequestDetail', { id: n.requestId });
  };

  if (error && !items) return <ErrorState text={error} onRetry={load} />;
  if (!items) return <Loader />;
  const unread = items.filter((n) => !n.isRead).length;
  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={load}>
      {cached ? <Notice tone="warning" text="Offline – showing saved notifications." /> : null}
      {serverConfig && !serverConfig.pushNotifications ? (
        <Notice tone="info" text="Push alerts are not set up yet. Updates appear here and on the Home screen while the app is open." />
      ) : null}
      {unread ? (
        <Button small title={`Mark all ${unread} as read`} variant="ghost" icon="check-circle"
          onPress={async () => {
            setItems((l) => l?.map((x) => ({ ...x, isRead: true })) ?? null);
            await runOrQueue('Mark all read', 'POST', '/notifications/read-all').catch(() => {});
            refreshUnread();
          }} />
      ) : null}
      {items.length === 0 ? <EmptyState icon="bell-outline" title="No notifications" text="Updates about your requests will appear here." />
        : items.map((n) => <NotificationCard key={n.id} n={n} onPress={() => open(n)} />)}
    </Screen>
  );
}
