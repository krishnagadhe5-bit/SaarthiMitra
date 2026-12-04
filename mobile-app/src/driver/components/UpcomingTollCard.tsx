import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { Icon } from './ui';
import { colors, font, radius, shadow, spacing, tint } from '../constants/theme';
import { formatRemaining } from '../routing/routeProgress';
import type { TollStatus } from '../tolls/routeTolls';
import { NO_TOLL_AHEAD, TOLL_UNAVAILABLE, WAITING_FOR_LOCATION } from '../tolls/types';

const OFF_ROUTE_TEXT = 'You are away from the planned route. Tolls update when the route is recalculated.';

/**
 * The Upcoming Toll Plaza card on the dashboard. A toll name and distance appear only in the NEXT state, i.e.
 * when the toll came from the configured toll-data source, lies on the active truck route and the GPS fix is live.
 */
export function UpcomingTollCard({ status, onPress }: { status: TollStatus; onPress: () => void }) {
  let main: string;
  let sub: string | null = null;
  let distance: string | null = null;
  let source: string | null = null;
  switch (status.kind) {
    case 'NO_JOURNEY':
      main = 'Upcoming Toll Plaza';
      sub = 'Shown during an active journey.';
      break;
    case 'LOADING':
      main = 'Upcoming Toll Plaza';
      sub = 'Checking toll plazas on your route…';
      break;
    case 'UNAVAILABLE':
      main = TOLL_UNAVAILABLE;
      sub = status.reason;
      break;
    case 'OFF_ROUTE':
      main = TOLL_UNAVAILABLE;
      sub = OFF_ROUTE_TEXT;
      source = status.source.name;
      break;
    case 'WAITING_FOR_LOCATION':
      main = status.lastKnownNext ? status.lastKnownNext.name : 'Upcoming Toll Plaza';
      sub = WAITING_FOR_LOCATION;
      source = status.source.name;
      break;
    case 'NO_TOLL_AHEAD':
      main = NO_TOLL_AHEAD;
      source = status.source.name;
      break;
    case 'NEXT':
      main = status.toll.name;
      distance = `${formatRemaining(status.remainingM)} away`;
      source = status.source.name;
      break;
  }
  const label = status.kind === 'NEXT' ? `Upcoming toll plaza ${status.toll.name}, ${formatRemaining(status.remainingM)} away` : 'Upcoming toll plaza details';

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={st.card}>
      <View style={st.iconBadge}><Icon name="boom-gate-up-outline" size={22} color={colors.secondary} /></View>
      <View style={st.body}>
        {status.kind === 'NEXT' || (status.kind === 'WAITING_FOR_LOCATION' && status.lastKnownNext) ? <Text style={st.overline}>Upcoming Toll Plaza</Text> : null}
        <Text style={st.title} numberOfLines={2}>{main}</Text>
        {distance ? <Text style={st.distance}>{distance}</Text> : null}
        {sub ? <Text style={st.sub} numberOfLines={3}>{sub}</Text> : null}
        {source ? <Text style={st.source} numberOfLines={1}>{`Toll data: ${source} · coverage not verified`}</Text> : null}
      </View>
      <Icon name="chevron-right" size={22} color={colors.textMuted} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md, ...shadow },
  iconBadge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: tint(colors.secondary, 0.16) },
  body: { flex: 1, marginHorizontal: spacing.md },
  overline: { fontSize: font.small, color: colors.textMuted, fontWeight: '700' },
  title: { fontSize: font.body, fontWeight: '800', color: colors.text },
  distance: { fontSize: font.body, fontWeight: '700', color: colors.primary, marginTop: 2 },
  sub: { fontSize: font.small, color: colors.textMuted, marginTop: 2 },
  source: { fontSize: font.small, color: colors.textMuted, marginTop: spacing.xs },
});
