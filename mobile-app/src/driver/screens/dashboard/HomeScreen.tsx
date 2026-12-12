import React, { useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text, Alert } from '../../components/T';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, font, radius, spacing } from '../../constants/theme';
import { AuthImage, Card, confirmDialog, Icon, Screen, StatusBadge } from '../../components/ui';
import { Logo } from '../../components/cards';
import { DASHBOARD_PHOTOS, QuickServiceCard, QuickServiceRow, SosHeroCard } from '../../components/HomeDashboardCards';
import { PendingBanner } from '../../components/PendingRequests';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { api } from '../../api/endpoints';
import { removePending, retryPending, sendSmsFallback, type PendingEmergency } from '../../services/emergency';
import { EMERGENCY_HELPLINE } from '../../config/env';
import type { ServiceRequest } from '../../types';
import type { MainStackParams } from '../../navigation/types';
import { requestTypeLabel } from '../../utils/format';
import { useNow } from '../../hooks/useNow';
import { resendWithLocation } from '../../hooks/usePendingActions';
import { useDriverLogs } from '../../hooks/useDriverLogs';
import { DriverLogsSections } from '../../components/DriverLogsSections';

type Nav = NativeStackNavigationProp<MainStackParams>;

export function HomeScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const app = useApp();
  const { t, location, unread, pendingEmergencies, safetyAlerts, fatigue, serverConfig } = app;
  // Only claim round-the-clock support when requests really reach a service.
  const requestsConnected = serverConfig?.requestsEnabled !== false;
  const [active, setActive] = useState<ServiceRequest[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const now = useNow();
  const logs = useDriverLogs();

  const load = useCallback(async () => {
    try {
      const a = await api.activeRequests();
      setActive(a.active);
    } catch {
      /* the list simply stays as it was */
    }
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const id = setInterval(load, 20000);
    return () => clearInterval(id);
  }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), app.refreshLocation(false), app.refreshUnread()]);
    setRefreshing(false);
  };

  const fatigueDue = (() => {
    if (!fatigue.tripStartedAt) return null;
    const since = new Date(fatigue.lastBreakAt || fatigue.tripStartedAt).getTime();
    const mins = Math.floor((now - since) / 60000);
    return mins >= fatigue.intervalMin ? mins : null;
  })();

  const firstName = profile?.fullName.split(' ')[0] ?? '';
  const where = location ? ([location.city, location.state].filter(Boolean).join(', ') || location.address || `${location.lat.toFixed(3)}, ${location.lng.toFixed(3)}`) : null;

  // Retries every saved request. Only a real confirmation from the service counts as "sent".
  const retry = async () => {
    setRetrying(true);
    const sent = await retryPending();
    setRetrying(false);
    if (sent.length) {
      Alert.alert('Request sent', `${requestTypeLabel(sent[0].type)} ${sent[0].publicId} was received.`);
      load();
      navigation.navigate('RequestDetail', { id: sent[0].id });
    } else {
      Alert.alert('Still not sent', 'The request is still saved on this phone. Nothing has been delivered. If it is urgent, send it by SMS or call 112.');
    }
  };

  const actionsFor = (p: PendingEmergency) => ({
    retrying,
    onRetry: retry,
    onResend: () => { resendWithLocation(p.localId, (r) => { load(); navigation.navigate('RequestDetail', { id: r.id }); }); },
    onSms: () => { sendSmsFallback(p, profile); },
    onDiscard: () => confirmDialog('Discard request?', 'This request was never received by anyone. Discard it only if you no longer need help.', 'Discard', () => { removePending(p.localId); }, true),
  });

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh} edges={['top', 'left', 'right']}>
      {/* Header: logo + name, notifications, profile */}
      <View style={st.header}>
        <Logo size={40} />
        <View style={st.headerIcons}>
          <Pressable onPress={() => navigation.navigate('Notifications')} accessibilityLabel={`${t('notifications')}, ${unread}`} hitSlop={10} style={st.iconBtn}>
            <Icon name={unread ? 'bell' : 'bell-outline'} size={28} color={colors.text} />
            {unread ? <View style={st.badge}><Text style={st.badgeText}>{unread > 99 ? '99+' : unread}</Text></View> : null}
          </Pressable>
          <Pressable onPress={() => navigation.navigate('Tabs', { screen: 'Profile' })} accessibilityLabel={t('profile')} hitSlop={6}>
            {profile?.photoUrl ? <AuthImage path={profile.photoUrl} style={st.avatar} /> : <View style={[st.avatar, st.avatarEmpty]}><Icon name="account" size={26} color={colors.textMuted} /></View>}
          </Pressable>
        </View>
      </View>

      <Text style={st.greeting} numberOfLines={1}>{t('hello')}, {firstName} 👋</Text>
      {where ? (
        <Text style={st.sub} numberOfLines={1}>📍 {where}{location?.source === 'MANUAL' ? ' (chosen manually)' : ''}</Text>
      ) : (
        <Pressable onPress={() => app.refreshLocation(true)} accessibilityRole="button" hitSlop={8}>
          <Text style={st.sub}>📍 {app.locating ? t('loading') : `${t('locationOff')} · ${t('allowLocation')}`}</Text>
        </Pressable>
      )}

      {/* Requests saved on the phone that were never delivered: one compact banner for all of them */}
      <PendingBanner items={pendingEmergencies} actionsFor={actionsFor} retrying={retrying} onRetry={retry} />

      {safetyAlerts.map((a) => (
        <Card key={a.zone.id} tone="danger">
          <Text style={{ fontWeight: '800', color: colors.text }}>{a.zone.name}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 2 }}>{a.zone.description}</Text>
        </Card>
      ))}
      {fatigueDue ? (
        <Card tone="warning" onPress={() => navigation.navigate('Safety')}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>☕ Time for a rest break</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>You started a driving timer {Math.floor(fatigueDue / 60)}h {fatigueDue % 60}m ago. Stop safely and rest.</Text>
        </Card>
      ) : null}

      {/* Active requests (only real ones) */}
      {active.map((r) => (
        <Card key={r.id} tone="info" onPress={() => navigation.navigate('RequestDetail', { id: r.id })}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', fontSize: font.body, color: colors.text, flexShrink: 1 }} numberOfLines={1}>{requestTypeLabel(r.type)}</Text>
            <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: font.tiny, marginLeft: spacing.sm }}>{r.publicId}</Text>
          </View>
          <View style={{ marginTop: 8 }}><StatusBadge status={r.status} label={r.statusLabel} /></View>
        </Card>
      ))}

      {/* Emergency SOS: full width and most prominent. Opens the existing SOS screen. */}
      <SosHeroCard title={t('emergencySos')} subtitle={requestsConnected ? '24/7 Roadside & breakdown support' : 'Roadside & breakdown help · service not connected yet'}
        action="TAP FOR HELP" onPress={() => navigation.navigate('Sos')} />

      {/* Three main services, equal tiles in one row */}
      <QuickServiceRow>
        <QuickServiceCard title="Tyre Help" subtitle="Punctures & shops" image={DASHBOARD_PHOTOS.tyre} effect="spin" color={colors.serviceTyre} onPress={() => navigation.navigate('TyreBurst')} />
        <QuickServiceCard title="Mechanic" subtitle="On-road repairs" image={DASHBOARD_PHOTOS.mechanic} effect="enter" color={colors.serviceMechanic} onPress={() => navigation.navigate('Mechanics')} />
        <QuickServiceCard title="Dhabas & Food" subtitle="Meals & rest stops" image={DASHBOARD_PHOTOS.food} effect="steam" color={colors.serviceFood} onPress={() => navigation.navigate('Food')} />
      </QuickServiceRow>

      {/* Driver's own journey and vehicle logs (typed by the driver, stored on this phone) */}
      <DriverLogsSections logs={logs} />

      {/* National emergency number: compact, never dominant */}
      <Pressable onPress={() => Linking.openURL(`tel:${EMERGENCY_HELPLINE}`)} style={st.helpline} accessibilityRole="button" accessibilityLabel={`Call ${EMERGENCY_HELPLINE}`}>
        <Icon name="phone" size={16} color={colors.dangerDark} />
        <Text style={st.helplineText} numberOfLines={2}>Life in danger? Call {EMERGENCY_HELPLINE} (national emergency)</Text>
      </Pressable>
    </Screen>
  );
}

const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarEmpty: { backgroundColor: colors.neutralSoft, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 2, right: 2, backgroundColor: colors.danger, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: colors.textInverse, fontSize: 10, fontWeight: '800' },
  greeting: { fontSize: font.h1, fontWeight: '800', color: colors.text },
  sub: { color: colors.text, marginTop: 2, marginBottom: spacing.md, fontSize: font.body },
  helpline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.dangerSoft, borderRadius: radius.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, marginTop: spacing.lg },
  helplineText: { color: colors.dangerDark, fontWeight: '700', fontSize: 13, flexShrink: 1 },
});
