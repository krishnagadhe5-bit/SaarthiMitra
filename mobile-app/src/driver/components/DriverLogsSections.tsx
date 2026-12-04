import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Text } from './T';
import { colors, font, radius, shadow, spacing, tint } from '../constants/theme';
import { Badge, Button, Icon, SectionHeader } from './ui';
import { SourceTag } from './SourceTag';
import { RouteMap } from './RouteMap';
import { JourneyRouteInfo } from './JourneyRouteInfo';
import { useJourneyRoute } from '../hooks/useJourneyRoute';
import { useLivePosition } from '../hooks/useLivePosition';
import { useRouteTolls } from '../hooks/useRouteTolls';
import { UpcomingTollCard } from './UpcomingTollCard';
import { DASHBOARD_PHOTOS, JourneyPhotoButton } from './HomeDashboardCards';
import { useAuth } from '../context/AuthContext';
import { resumeSharing } from '../sharing/liveShareRunner';
import { readCurrentPoint } from '../sharing/livePoint';
import { useApp } from '../context/AppContext';
import { useNow } from '../hooks/useNow';
import { api } from '../api/endpoints';
import { journeyStatusLabel } from '../constants/logs';
import { formatDuration, formatDay, minutesBetween } from '../utils/dates';
import { isLowBalance } from '../utils/fastag';
import { formatMoney } from '../utils/format';
import type { DriverLogs } from '../hooks/useDriverLogs';
import type { MainStackParams } from '../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParams>;

/**
 * Home dashboard sections under the four service cards: Ongoing Journey Info and My Vehicles & Logs
 * (Fuel Log, FASTag Status, Upcoming Toll Plaza). Fuel and FASTag values were typed by the driver and are
 * stored on this phone. The upcoming toll comes only from the configured toll-data source for the active
 * truck route; empty states say so instead of showing placeholders.
 */
export function DriverLogsSections({ logs }: { logs: DriverLogs }) {
  const navigation = useNavigation<Nav>();
  const { tx } = useApp();
  const now = useNow(30000);
  const { profile } = useAuth();
  const focused = useIsFocused();
  const [registration, setRegistration] = useState<string | null>(null);

  useEffect(() => {
    api.trucks().then((list) => setRegistration((list.find((t) => t.isPrimary) ?? list[0])?.registrationNumber ?? null)).catch(() => setRegistration(null));
  }, []);

  const { journey, fuel, fastag } = logs;
  // The phone's GPS is followed only while a journey is active and this screen is in front.
  const gps = useLivePosition(!!journey && focused, 15000);
  const routeInfo = useJourneyRoute(profile?.id ?? null, journey, gps.position);
  // Upcoming toll plaza: only during an active journey, from the same route and GPS readings (no extra subscription).
  const tolls = useRouteTolls(journey, routeInfo, gps);

  // After the app is reopened, continue a live-share session whose journey is still running (or close it).
  const userId = profile?.id ?? null;
  const logsLoading = logs.loading;
  const journeyId = journey?.id ?? null;
  useEffect(() => {
    if (userId && !logsLoading) resumeSharing(userId, journeyId, readCurrentPoint).catch(() => {});
  }, [userId, logsLoading, journeyId]);
  const lastFuel = fuel[0] ?? null;
  const low = isLowBalance(fastag);

  return (
    <>
      <SectionHeader title="Ongoing Journey Info" />
      <Pressable onPress={() => navigation.navigate('Journey')} accessibilityRole="button" style={st.card}>
        {journey ? (
          <>
            <View style={st.row}>
              <Text style={st.cardTitle} numberOfLines={1}>{journey.origin} → {journey.destination}</Text>
              <Badge label={journeyStatusLabel(journey.status)} tone={journey.status === 'BREAKDOWN' || journey.status === 'DELAYED' ? 'warning' : 'info'} />
            </View>
            <Text style={st.sub}>{tx('Time since start')}: {formatDuration(minutesBetween(journey.startedAt, now))}</Text>
            {routeInfo.state.kind === 'READY' ? (
              <Pressable onPress={() => navigation.navigate('JourneyMap')} accessibilityRole="button" accessibilityLabel="Open journey map" style={st.mapWrap}>
                <RouteMap points={routeInfo.points} origin={journey.originPoint ?? null} destination={journey.destinationPoint ?? null} position={gps.position} height={140} />
                <View style={st.expand}><Icon name="arrow-expand" size={16} color={colors.primary} /></View>
              </Pressable>
            ) : null}
            <JourneyRouteInfo compact route={routeInfo} position={gps} onEditTruck={() => navigation.navigate('TruckForm', routeInfo.truck ? { id: routeInfo.truck.id } : undefined)} />
            <View style={st.tagRow}><SourceTag source={['DEVICE', 'DRIVER', 'LOCAL']} /></View>
          </>
        ) : (
          <>
            <Text style={st.cardTitle}>No journey in progress</Text>
            <Text style={st.sub}>{tx('No active journey. Start a journey to see your route.')}</Text>
          </>
        )}
        {/* Primary action centred; live-location sharing as a smaller text action directly below. */}
        <View style={st.btnStack}>
          <JourneyPhotoButton title={journey ? 'Update journey' : 'Start journey'} image={DASHBOARD_PHOTOS.truck} variant="secondary" effect="drive" onPress={() => navigation.navigate('Journey')} style={st.primaryBtn} />
          <Pressable onPress={() => navigation.navigate('ShareLocation')} accessibilityRole="button" accessibilityLabel="Share Live Location" hitSlop={{ top: 6, bottom: 6, left: 12, right: 12 }}
            style={({ pressed }) => [st.shareLink, pressed && { opacity: 0.6 }]}>
            <Icon name="share-variant" size={16} color={colors.primary} />
            <Text style={st.shareText}>Share Live Location</Text>
          </Pressable>
        </View>
      </Pressable>

      <SectionHeader title="My Vehicles & Logs" />
      <Pressable onPress={() => navigation.navigate('FuelLog')} accessibilityRole="button" style={st.card}>
        <View style={st.row}>
          <View style={[st.iconBadge, { backgroundColor: tint(colors.primary, 0.12) }]}><Icon name="gas-station" size={22} color={colors.primary} /></View>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <Text style={st.cardTitle} numberOfLines={1}>{tx('Fuel Log')}{(lastFuel?.registrationNumber ?? registration) ? ` • ${lastFuel?.registrationNumber ?? registration}` : ''}</Text>
            <Text style={st.sub} numberOfLines={2}>{lastFuel ? `${tx('Last fuel filled at')} ${lastFuel.odometerKm.toLocaleString('en-IN')} km · ${formatDay(lastFuel.date)}` : tx('No fuel entries yet')}</Text>
          </View>
          <Button small title="Add Fuel" icon="plus" onPress={() => navigation.navigate('FuelEntry')} />
        </View>
        <View style={st.tagRow}><SourceTag source={['DRIVER', 'LOCAL']} /></View>
      </Pressable>

      <Pressable onPress={() => navigation.navigate('Fastag')} accessibilityRole="button" style={st.card}>
        <View style={st.row}>
          <View style={[st.iconBadge, { backgroundColor: tint(colors.secondary, 0.16) }]}><Icon name="credit-card-chip-outline" size={22} color={colors.secondary} /></View>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <View style={st.titleRow}>
              <Text style={st.cardTitle}>{tx('Fastag Status')}</Text>
              {low ? <Badge label="Low Balance" tone="warning" /> : null}
            </View>
            <Text style={st.sub}>{fastag.balance != null ? `${tx('Current balance')}: ${formatMoney(fastag.balance)}` : tx('Balance not entered')}</Text>
          </View>
          <Button small title="Recharge" onPress={() => navigation.navigate('Recharge')} />
        </View>
        <View style={st.tagRow}><SourceTag source={fastag.balance != null ? ['DRIVER', 'LOCAL'] : 'AWAITING'} /></View>
      </Pressable>

      <UpcomingTollCard status={tolls.status} onPress={() => navigation.navigate('Toll')} />
    </>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md, ...shadow },
  row: { flexDirection: 'row', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  cardTitle: { flexShrink: 1, fontSize: font.body, fontWeight: '800', color: colors.text },
  sub: { fontSize: font.small, color: colors.textMuted, marginTop: 2 },
  tagRow: { marginTop: spacing.sm },
  mapWrap: { marginVertical: spacing.sm },
  expand: { position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  btnStack: { alignItems: 'center', marginTop: spacing.sm },
  // Same height and look as before; fixed centred width instead of half the row.
  primaryBtn: { flex: 0, alignSelf: 'center', width: '72%', maxWidth: 300 },
  // Compact text action (32 dp tall, 44 dp touch area with hitSlop) so the card grows as little as possible.
  shareLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 32, marginTop: 2, paddingHorizontal: spacing.md },
  shareText: { fontSize: font.small, fontWeight: '700', color: colors.primary },
  iconBadge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
