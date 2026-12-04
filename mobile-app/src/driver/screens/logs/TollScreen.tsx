import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, radius, spacing, tint } from '../../constants/theme';
import { Button, EmptyState, Icon, Loader, Notice, Screen } from '../../components/ui';
import { UpcomingTollCard } from '../../components/UpcomingTollCard';
import { useAuth } from '../../context/AuthContext';
import { repositories } from '../../data';
import { useJourneyRoute } from '../../hooks/useJourneyRoute';
import { useLivePosition } from '../../hooks/useLivePosition';
import { useRouteTolls } from '../../hooks/useRouteTolls';
import { formatRemaining } from '../../routing/routeProgress';
import { TOLL_COVERAGE_NOTE } from '../../tolls/types';
import type { Journey } from '../../types/logs';
import type { MainScreen } from '../../navigation/types';

/**
 * Toll plazas on the active journey's truck route, in the order the truck will reach them. Toll names and
 * positions come only from the configured toll-data source; distances only from the route and a live GPS fix.
 */
export function TollScreen({ navigation }: MainScreen<'Toll'>) {
  const { profile } = useAuth();
  const userId = profile?.id ?? null;
  const [journey, setJourney] = useState<Journey | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!userId) return;
    repositories.journey.getActive(userId).then((j) => {
      setJourney(j);
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, [userId]);

  const gps = useLivePosition(!!journey, 10000);
  const route = useJourneyRoute(userId, journey, gps.position);
  const tolls = useRouteTolls(journey, route, gps);

  if (!loaded) return <Loader />;
  if (!journey) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <EmptyState icon="boom-gate-up-outline" title="No active journey. Start a journey to see your route." text="Upcoming toll plazas are tracked only during an active journey." action="Start a journey" onAction={() => navigation.replace('Journey')} />
      </Screen>
    );
  }

  const status = tolls.status;
  const showRetry = status.kind === 'UNAVAILABLE';
  const showCoverage = status.kind === 'NEXT' || status.kind === 'NO_TOLL_AHEAD' || status.kind === 'WAITING_FOR_LOCATION' || status.kind === 'OFF_ROUTE';

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <Text style={st.route} numberOfLines={1}>{journey.origin} → {journey.destination}</Text>
      <UpcomingTollCard status={status} onPress={() => navigation.navigate('JourneyMap')} />

      {showCoverage ? <Notice tone="warning" icon="alert-outline" title="Coverage not verified" text={TOLL_COVERAGE_NOTE} /> : null}

      {tolls.lines.length ? (
        <View style={st.list}>
          <Text style={st.listTitle}>Toll plazas on your route</Text>
          {tolls.lines.map((l, i) => (
            <View key={l.toll.id} style={[st.row, i > 0 && st.rowBorder]}>
              <View style={[st.dot, { backgroundColor: l.passed ? colors.border : tint(colors.secondary, 0.2) }]}>
                <Icon name={l.passed ? 'check' : 'boom-gate-up-outline'} size={16} color={l.passed ? colors.textMuted : colors.secondary} />
              </View>
              <Text style={[st.name, l.passed && st.passed]} numberOfLines={2}>{l.toll.name}</Text>
              <Text style={[st.dist, l.passed && st.passed]}>{l.passed || l.remainingM == null ? 'Passed' : formatRemaining(l.remainingM)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {showRetry ? (
        <View style={st.actions}>
          <Button title="Try again" icon="refresh" variant="secondary" onPress={() => { tolls.retry(); route.refresh(); }} />
        </View>
      ) : null}
      <Text style={st.foot}>Distances are measured along your truck route from your latest GPS reading. Tracking runs only while the app is open.</Text>
    </Screen>
  );
}

const st = StyleSheet.create({
  route: { fontSize: font.body, fontWeight: '800', color: colors.text, marginBottom: spacing.md },
  list: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginTop: spacing.md },
  listTitle: { fontSize: font.small, fontWeight: '800', color: colors.textMuted, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: font.body, fontWeight: '700', color: colors.text },
  dist: { fontSize: font.body, fontWeight: '700', color: colors.primary },
  passed: { color: colors.textMuted, fontWeight: '400' },
  actions: { marginTop: spacing.md },
  foot: { fontSize: font.small, color: colors.textMuted, marginTop: spacing.lg },
});
