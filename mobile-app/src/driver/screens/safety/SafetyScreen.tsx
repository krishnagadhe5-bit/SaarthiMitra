import React from 'react';
import { View } from 'react-native';
import { Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Badge, Button, Card, ChipSelect, EmptyState, Notice, SampleBadge, Screen, SectionHeader } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import { distanceKm } from '../../services/location';
import { formatKm, formatDateTime } from '../../utils/format';
import { useNow } from '../../hooks/useNow';

const INTERVALS = [{ value: '90', label: '1.5 h' }, { value: '120', label: '2 h' }, { value: '180', label: '3 h' }, { value: '240', label: '4 h' }];

export function SafetyScreen() {
  const { fatigue, setFatigue, safetyZones, safetyAlerts, location } = useApp();
  const now = useNow();
  const since = fatigue.tripStartedAt ? new Date(fatigue.lastBreakAt || fatigue.tripStartedAt).getTime() : null;
  // The clock ticks once a minute, so right after Start it can be older than the start time: never show a negative time (QA BUG-7).
  const mins = since ? Math.max(0, Math.floor((now - since) / 60000)) : 0;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <SectionHeader title="Rest break reminder" />
      <Card>
        <Notice tone="info" text="This is a simple timer reminder. It does NOT detect tiredness automatically. Always stop when you feel sleepy." />
        <ChipSelect label="Remind me to rest every" options={INTERVALS} value={String(fatigue.intervalMin)} onChange={(v: string) => setFatigue({ ...fatigue, intervalMin: Number(v) })} />
        {fatigue.tripStartedAt ? (
          <>
            <Text style={{ fontSize: 16, color: colors.text }}>Trip started: {formatDateTime(fatigue.tripStartedAt)}</Text>
            <Text style={{ fontSize: 16, color: colors.text, marginTop: 4 }}>Driving since last break: {Math.floor(mins / 60)}h {mins % 60}m</Text>
            {mins >= fatigue.intervalMin ? <Notice tone="warning" title="Rest break due" text="Find a safe place to stop and rest for at least 15–30 minutes." /> : null}
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
              <Button small title="I took a break" icon="coffee" variant="success" style={{ flex: 1 }} onPress={() => setFatigue({ ...fatigue, lastBreakAt: new Date().toISOString() })} />
              <Button small title="End trip" icon="close" variant="secondary" style={{ flex: 1 }} onPress={() => setFatigue({ ...fatigue, tripStartedAt: null, lastBreakAt: null })} />
            </View>
          </>
        ) : (
          <Button title="Start driving timer" icon="timer-outline" onPress={() => setFatigue({ ...fatigue, tripStartedAt: new Date().toISOString(), lastBreakAt: null })} />
        )}
      </Card>

      <SectionHeader title="Safety zones near you" />
      {safetyAlerts.length ? <Notice tone="danger" title="You are inside a safety zone" text={safetyAlerts.map((a) => a.zone.name).join(', ')} /> : null}
      {!location ? <Text style={{ color: colors.textMuted }}>Share your location to see safety zones.</Text>
        : safetyZones.length === 0 ? <EmptyState icon="shield-alert" title="No safety zones listed" text="No configured unsafe or night-risk zones within 50 km." />
          : safetyZones.map((z) => (
            <Card key={z.id} tone={z.type === 'UNSAFE' ? 'danger' : 'warning'}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge label={z.type === 'UNSAFE' ? 'Unsafe zone' : 'Night risk zone'} tone={z.type === 'UNSAFE' ? 'danger' : 'warning'} icon={z.type === 'UNSAFE' ? 'shield-alert' : 'weather-night'} />
                {z.isSample ? <SampleBadge /> : null}
              </View>
              <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, marginTop: 6 }}>{z.name}</Text>
              <Text style={{ color: colors.text, marginTop: 4 }}>{z.description}</Text>
              <Text style={{ color: colors.textMuted, marginTop: 4 }}>
                {formatKm(distanceKm(location, z.center))} away · radius {formatKm(z.radiusM / 1000)}
                {z.type === 'NIGHT_RISK' && z.nightStartHour != null ? ` · risky ${z.nightStartHour}:00–${z.nightEndHour}:00` : ''}
              </Text>
            </Card>
          ))}
      <Notice tone="info" text="Zone warnings use your phone's GPS while the app is open. They never send an alert or SOS automatically." />
    </Screen>
  );
}
