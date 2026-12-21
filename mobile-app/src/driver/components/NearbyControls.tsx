import React from 'react';
import { View } from 'react-native';
import { Text } from './T';
import { colors, spacing } from '../constants/theme';
import { Button, Card, ChipSelect, Icon, Notice } from './ui';
import { useApp } from '../context/AppContext';
import { timeAgo } from '../utils/format';

/** Search distances offered on every nearby-places screen. */
export const RADII = [5, 10, 20, 50];
export const DEFAULT_RADIUS = 10;
const RADIUS_OPTIONS = RADII.map((r) => ({ value: String(r), label: `${r} km` }));

/**
 * Top of every location-based list: where the search is centred (real GPS or a place the driver chose),
 * a refresh action, and the search radius.
 */
export function NearbyControls({ radius, onRadius, onRefreshed }: { radius: number; onRadius: (r: number) => void; onRefreshed?: () => void }) {
  const { location, locationUpdatedAt, refreshLocation, locating, tx } = useApp();
  const label = location ? ([location.address, [location.city, location.state].filter(Boolean).join(', ')].find((x) => x && x.length > 3) || `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`) : '';

  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="crosshairs-gps" size={22} color={colors.text} />
          <View style={{ flex: 1, marginLeft: spacing.sm }}>
            <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={2}>{label}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {tx(location?.source === 'MANUAL' ? 'Chosen manually' : 'GPS')}{locationUpdatedAt ? ` · ${tx(timeAgo(locationUpdatedAt))}` : ''}
            </Text>
          </View>
          <Button small title="Refresh" icon="refresh" variant="secondary" loading={locating} onPress={async () => { await refreshLocation(true); onRefreshed?.(); }} />
        </View>
      </Card>
      <ChipSelect label="Search distance" options={RADIUS_OPTIONS} value={String(radius)} onChange={(v: string) => onRadius(Number(v))} />
    </>
  );
}

/** Explains where nearby places come from, so nothing looks more certain than it is. */
export function PlacesSourceNotice({ listed = false }: { listed?: boolean }) {
  return listed ? (
    <Notice tone="info" text="These garages are from SaarthiMitra's own survey. They are not verified yet, so please call before you go." />
  ) : (
    <Notice tone="info" text="These places come from OpenStreetMap and are not verified by SaarthiMitra. Availability, ratings, stock and prices are not available, so please call before you go." />
  );
}
