import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, font, spacing } from '../constants/theme';
import { Button, Icon, Notice } from './ui';
import { useApp } from '../context/AppContext';
import { formatRemaining } from '../routing/routeProgress';
import { TRUCK_ROUTE_DISCLAIMER } from '../routing/types';
import type { JourneyRoute } from '../hooks/useJourneyRoute';
import type { LivePosition } from '../hooks/useLivePosition';

/** "18:45", or "04 Dec, 02:10" when the arrival is not today. */
export function formatEta(etaMs: number, nowMs: number = Date.now()): string {
  const eta = new Date(etaMs);
  const time = eta.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (eta.toDateString() === new Date(nowMs).toDateString()) return time;
  return `${eta.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}, ${time}`;
}

interface Props {
  route: JourneyRoute;
  position: LivePosition;
  /** Opens the vehicle profile so the driver can add the missing size / weight. */
  onEditTruck: () => void;
  /** Smaller text for the dashboard card. */
  compact?: boolean;
}

/**
 * Remaining distance, estimated arrival and the truck-route status for the active journey. Every number
 * comes from the truck-routing provider's route and the phone's GPS; when either is missing the reason is
 * shown instead of a value.
 */
export function JourneyRouteInfo({ route, position, onEditTruck, compact }: Props) {
  const { tx } = useApp();
  const { state, progress } = route;

  switch (state.kind) {
    case 'NO_JOURNEY':
      return <Text style={st.muted}>No active journey. Start a journey to see your route.</Text>;

    case 'NO_COORDINATES':
      return <Notice tone="warning" text="The places of this journey could not be located on the map, so no route can be shown. End the journey and start it again with places that can be found." />;

    case 'NEEDS_TRUCK_PROFILE':
      return (
        <>
          <Notice tone="warning" icon="truck-alert-outline" title="Truck size and weight needed"
            text={`A truck route needs your truck's ${state.missing.join(', ')}. Add them to your vehicle profile. Until then no route is shown, because an ordinary car route is not safe for a truck.`} />
          <Button small title="Add truck details" icon="truck" variant="secondary" onPress={onEditTruck} />
        </>
      );

    case 'TRUCK_ROUTING_UNAVAILABLE':
      return (
        <>
          <Notice tone="warning" icon="alert-outline" title="Truck route unavailable" text={tx(state.message)} />
          {!compact ? <Text style={st.tiny}>{state.missingConfiguration}</Text> : null}
        </>
      );

    case 'LOADING':
      return (
        <View style={st.row}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[st.muted, { marginLeft: spacing.sm }]}>Calculating truck route…</Text>
        </View>
      );

    case 'ERROR':
      return (
        <>
          <Notice tone="danger" text={state.message} />
          <Text style={st.muted}>{tx('Truck-specific route verification is unavailable. Check road restrictions before travelling.')}</Text>
          <Button small title="Try again" icon="refresh" variant="secondary" onPress={route.refresh} style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }} />
        </>
      );

    case 'READY': {
      const critical = state.route.notices.filter((n) => n.severity === 'critical');
      return (
        <>
          <View style={st.stats}>
            <View style={{ flex: 1 }}>
              <Text style={st.value}>{progress ? formatRemaining(progress.remainingM) : '—'}</Text>
              <Text style={st.label}>Remaining distance</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={st.value}>{progress ? formatEta(progress.etaMs) : '—'}</Text>
              <Text style={st.label}>Estimated arrival</Text>
            </View>
          </View>
          {!progress ? <PositionHint position={position} /> : null}
          <View style={st.row}>
            <Icon name="truck-check-outline" size={16} color={colors.primary} />
            <Text style={st.tag}>{tx('Truck route')} · {state.route.providerName} · {formatRemaining(state.route.distanceM)}</Text>
          </View>
          {critical.length ? (
            <Notice tone="danger" icon="alert-octagon-outline" title="Truck restriction warning" text={`${critical.map((n) => n.title).join('. ')}. ${tx('Do not follow this route without checking the road.')}`} />
          ) : null}
          {route.warning ? <Text style={st.tiny}>{route.warning}</Text> : null}
          {!compact ? <Text style={st.tiny}>{tx(TRUCK_ROUTE_DISCLAIMER)}</Text> : null}
        </>
      );
    }
  }
}

function PositionHint({ position }: { position: LivePosition }) {
  const text = position.status === 'denied'
    ? 'Location permission is off. Allow location to see your position and the remaining distance.'
    : position.status === 'unavailable'
      ? 'Your location is not available right now.'
      : 'Waiting for your GPS position…';
  return <Text style={st.tiny}>{text}</Text>;
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xs },
  stats: { flexDirection: 'row', gap: spacing.md, marginVertical: spacing.xs },
  value: { fontSize: font.h2, fontWeight: '800', color: colors.text },
  label: { fontSize: 12, color: colors.textMuted },
  muted: { fontSize: font.small, color: colors.textMuted },
  tag: { fontSize: 12, fontWeight: '700', color: colors.primary },
  tiny: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs, lineHeight: 17 },
});
