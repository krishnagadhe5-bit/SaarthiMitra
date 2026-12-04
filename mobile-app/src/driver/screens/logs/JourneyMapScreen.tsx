import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, font, radius, shadow, spacing } from '../../constants/theme';
import { Button, Icon, Loader } from '../../components/ui';
import { RouteMap, type RouteMapHandle } from '../../components/RouteMap';
import { JourneyRouteInfo } from '../../components/JourneyRouteInfo';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { repositories } from '../../data';
import { useJourneyRoute } from '../../hooks/useJourneyRoute';
import { useLivePosition } from '../../hooks/useLivePosition';
import { GOOGLE_MAPS_TRUCK_WARNING, googleMapsDirectionsUrl } from '../../routing/externalMaps';
import { journeyStatusLabel } from '../../constants/logs';
import type { Journey } from '../../types/logs';
import type { MainScreen } from '../../navigation/types';

/**
 * Full-screen journey map: the route, the truck's real GPS position and the destination, with zoom,
 * recenter and "open in Google Maps". The position updates every few seconds while this screen is open.
 */
export function JourneyMapScreen({ navigation }: MainScreen<'JourneyMap'>) {
  const { profile } = useAuth();
  const { tx } = useApp();
  const userId = profile?.id ?? null;
  const [journey, setJourney] = useState<Journey | null>(null);
  const [loaded, setLoaded] = useState(false);
  const mapRef = useRef<RouteMapHandle>(null);

  const gps = useLivePosition(true, 8000);
  const route = useJourneyRoute(userId, journey, gps.position);

  useEffect(() => {
    if (!userId) return;
    repositories.journey.getActive(userId).then((j) => {
      setJourney(j);
      setLoaded(true);
    });
  }, [userId]);

  if (!loaded) return <Loader />;
  if (!journey) {
    return (
      <View style={st.center}>
        <Icon name="map-marker-off-outline" size={44} color={colors.textMuted} />
        <Text style={st.emptyTitle}>No active journey. Start a journey to see your route.</Text>
        <Button title="Start a journey" icon="play" onPress={() => navigation.replace('Journey')} style={{ marginTop: spacing.lg, alignSelf: 'stretch' }} />
      </View>
    );
  }

  const destination = journey.destinationPoint ?? null;
  const openGoogleMaps = () => {
    if (!destination) return;
    Alert.alert('Open in Google Maps?', GOOGLE_MAPS_TRUCK_WARNING, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open', onPress: () => Linking.openURL(googleMapsDirectionsUrl(gps.position ?? journey.originPoint ?? null, destination, route.points)).catch(() => Alert.alert('Could not open Google Maps', 'Google Maps is not available on this phone.')) },
    ]);
  };

  return (
    <View style={st.screen}>
      <View style={st.mapBox}>
        <RouteMap ref={mapRef} points={route.points} origin={journey.originPoint ?? null} destination={destination} position={gps.position}
          height="fill" interactive showZoomControls />
        <View style={st.controls} pointerEvents="box-none">
          <MapButton icon="plus" label="Zoom in" onPress={() => mapRef.current?.zoomBy(0.5)} />
          <MapButton icon="minus" label="Zoom out" onPress={() => mapRef.current?.zoomBy(2)} />
          <MapButton icon="crosshairs-gps" label="Recenter on my location" onPress={() => (gps.position ? mapRef.current?.recenter() : Alert.alert('Location needed', gps.status === 'denied' ? 'Allow location for this app in your phone settings.' : 'Your GPS position is not available yet.'))} />
          <MapButton icon="fit-to-screen-outline" label="Show whole route" onPress={() => mapRef.current?.fitRoute()} />
        </View>
      </View>

      <View style={st.sheet}>
        <Text style={st.route} numberOfLines={2}>{journey.origin} → {journey.destination}</Text>
        <Text style={st.status}>{tx('Status')}: {journeyStatusLabel(journey.status)}</Text>
        <JourneyRouteInfo route={route} position={gps} onEditTruck={() => navigation.navigate('TruckForm', route.truck ? { id: route.truck.id } : undefined)} />
        <View style={st.actions}>
          <Button small title="Open in Google Maps" icon="google-maps" variant="secondary" disabled={!destination} onPress={openGoogleMaps} style={{ flex: 1 }} />
          <Button small title="Share Live Location" icon="share-variant" variant="accent" onPress={() => navigation.navigate('ShareLocation')} style={{ flex: 1 }} />
        </View>
      </View>
    </View>
  );
}

function MapButton({ icon, label, onPress }: { icon: 'plus' | 'minus' | 'crosshairs-gps' | 'fit-to-screen-outline'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.mapBtn, pressed && { backgroundColor: colors.primaryLight }]}>
      <Icon name={icon} size={22} color={colors.primary} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  mapBox: { flex: 1 },
  controls: { position: 'absolute', right: spacing.md, top: spacing.md, gap: spacing.sm },
  mapBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, ...shadow },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, borderTopWidth: 1, borderColor: colors.border },
  route: { fontSize: font.h3, fontWeight: '800', color: colors.text },
  status: { fontSize: font.small, color: colors.textMuted, marginTop: 2, marginBottom: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.background },
  emptyTitle: { fontSize: font.body, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: spacing.md },
});
