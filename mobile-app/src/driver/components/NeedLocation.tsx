import React, { useState } from 'react';
import { Text, Alert } from './T';
import { View } from 'react-native';
import { Button, Card, Icon, Input, Screen } from './ui';
import { colors, font, spacing } from '../constants/theme';
import { useApp } from '../context/AppContext';
import { geocodePlace, openSettings } from '../services/location';

/**
 * Shown when a nearby-places screen needs a location and none is available.
 * Explains why, lets the driver retry GPS permission, or choose a place by name.
 * No location is ever invented: without GPS or a chosen place, no results are shown.
 */
export function NeedLocation() {
  const { refreshLocation, setManualLocation, locating, locationPermission, locationError } = useApp();
  const [manual, setManual] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const blocked = locationPermission === 'blocked';

  const find = async () => {
    if (query.trim().length < 3) return Alert.alert('Enter a place', 'Type a landmark, village, highway km stone or city.');
    setSearching(true);
    try {
      const r = await geocodePlace(query.trim());
      if (!r) Alert.alert('Not found', 'Could not find that place. Try a nearby town or landmark name.');
      else setManualLocation(r);
    } catch {
      Alert.alert('Search failed', 'Place search needs internet. Use GPS instead.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Card>
        <View style={{ alignItems: 'center', paddingVertical: spacing.md }}>
          <Icon name="map-marker-off-outline" size={44} color={colors.textMuted} />
          <Text style={{ fontSize: font.h3, fontWeight: '800', color: colors.text, marginTop: spacing.sm }}>Location needed</Text>
          <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 21 }}>
            {locationError || 'We use your location only to find services near you. Nothing is shown unless we know where you are.'}
          </Text>
        </View>
        <Button title={blocked ? 'Open settings' : 'Allow location'} icon={blocked ? 'cog' : 'crosshairs-gps'} loading={locating}
          onPress={blocked ? openSettings : () => refreshLocation(true)} />
        <Button title="Choose location manually" icon="map-search-outline" variant="secondary" onPress={() => setManual((m) => !m)} style={{ marginTop: spacing.sm }} />
        {manual ? (
          <View style={{ marginTop: spacing.md }}>
            <Input label="Landmark / place" value={query} onChangeText={setQuery} placeholder="e.g. Kolhapur, NH48 toll plaza" returnKeyType="search" onSubmitEditing={find} />
            <Button small title="Find this place" icon="magnify" loading={searching} onPress={find} />
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}
