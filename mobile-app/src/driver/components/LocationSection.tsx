import React, { useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from './T';
import { colors, font, spacing } from '../constants/theme';
import { Badge, Button, Card, Icon, Input, Notice } from './ui';
import { useApp } from '../context/AppContext';
import { geocodePlace, openSettings, placeSearchMessage } from '../services/location';
import type { LocationPayload } from '../types';
import { timeAgo } from '../utils/format';
import { useNow } from '../hooks/useNow';
import { fixProblem, FIX_MAX_AGE_MS } from '../services/emergencyRules';

/**
 * Location block used on request forms: the real GPS reading (latitude, longitude, accuracy, last update),
 * Refresh GPS, and Enter Manually (a place the driver types, turned into coordinates). Reports the chosen
 * location to the parent. A location is never invented.
 */
export function LocationSection({ value, onChange, emergency }: { value: LocationPayload | null; onChange: (l: LocationPayload | null) => void; /** SOS forms: warn when the GPS fix is old or inaccurate and only accept a recent last-known fix. */ emergency?: boolean }) {
  const { refreshLocation, locating, locationPermission, gpsEnabled, locationError, locationUpdatedAt, tx } = useApp();
  const now = useNow(15000);
  const [manual, setManual] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const useGps = async () => {
    const l = await refreshLocation(true, emergency ? { maxAgeMs: FIX_MAX_AGE_MS } : undefined);
    if (l) {
      onChange(l);
      setManual(false);
    }
  };

  const findPlace = async () => {
    if (query.trim().length < 3) return Alert.alert('Enter a place', 'Type a landmark, village, highway km stone or city.');
    setSearching(true);
    try {
      const r = await geocodePlace(query.trim());
      if (!r) Alert.alert('Not found', 'Could not find that place. Try a nearby town or landmark name.');
      else {
        onChange(r);
        setManual(false);
      }
    } catch (e) {
      Alert.alert('Search failed', placeSearchMessage(e));
    } finally {
      setSearching(false);
    }
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="map-marker" size={22} color={colors.primary} />
          <Text style={{ fontWeight: '800', fontSize: font.body, marginLeft: 6, color: colors.text }}>Your location</Text>
        </View>
        {value ? <Badge label={value.source === 'MANUAL' ? 'Entered manually' : 'GPS'} tone={value.source === 'MANUAL' ? 'warning' : 'success'} /> : <Badge label="Required" tone="danger" />}
      </View>

      {value ? (
        <View style={{ marginTop: spacing.sm }}>
          <Text style={{ fontSize: font.body, fontWeight: '600', color: colors.text }}>{value.address || 'Address not available'}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4, fontSize: font.small }}>
            {tx('Latitude')} {value.lat.toFixed(5)} · {tx('Longitude')} {value.lng.toFixed(5)}
          </Text>
          <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: font.small }}>
            {value.accuracy ? `${tx('Accuracy')} ±${Math.round(value.accuracy)} m` : tx('Accuracy not available')}
            {value.source === 'GPS' && locationUpdatedAt ? ` · ${tx('Updated')} ${tx(timeAgo(locationUpdatedAt))}` : ''}
          </Text>
        </View>
      ) : (
        <View style={{ marginTop: spacing.sm }}>
          {locationPermission === 'blocked' ? (
            <Notice tone="danger" text="Location permission is blocked. Open phone settings and allow location for this app, or enter your location manually." />
          ) : !gpsEnabled ? (
            <Notice tone="warning" text="GPS is turned off. Turn on location in your phone, or enter your location manually." />
          ) : (
            <Notice tone="warning" text={locationError || 'We need your location to send help to the right place. It is shared only with the provider handling your request.'} />
          )}
        </View>
      )}

      {emergency && value?.source === 'GPS' ? (() => {
        const problem = fixProblem(locationUpdatedAt, value.accuracy, now);
        if (!problem) return null;
        return (
          <View style={{ marginTop: spacing.sm }}>
            <Notice tone="warning" title="Check your location" text={problem === 'old'
              ? 'This GPS reading is more than 2 minutes old. Tap Refresh GPS so help is sent to where you are now.'
              : 'The GPS reading is not very accurate (more than 200 m). Move to an open area and tap Refresh GPS.'} />
          </View>
        );
      })() : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
        {locationPermission === 'blocked' ? (
          <Button small title="Open settings" icon="cog" variant="secondary" onPress={openSettings} style={{ flex: 1 }} />
        ) : (
          <Button small title="Refresh GPS" icon="crosshairs-gps" variant="secondary" loading={locating} onPress={useGps} style={{ flex: 1 }} />
        )}
        <Button small title="Enter Manually" icon="pencil" variant="secondary" onPress={() => setManual((m) => !m)} style={{ flex: 1 }} />
      </View>

      {manual ? (
        <View style={{ marginTop: spacing.md }}>
          <Input label="Landmark / place" value={query} onChangeText={setQuery} placeholder="e.g. Khed Shivapur toll plaza, NH48" returnKeyType="search" onSubmitEditing={findPlace} />
          <Button small title="Find this place" icon="map-search-outline" loading={searching} onPress={findPlace} />
        </View>
      ) : null}
    </Card>
  );
}
