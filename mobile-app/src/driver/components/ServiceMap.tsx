import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { radius } from '../constants/theme';
import type { GeoPoint } from '../types';

export interface MapPin extends GeoPoint {
  id: string;
  title: string;
  description?: string;
  color?: string;
}

/**
 * Map showing the driver and service locations. Only real coordinates are plotted. With `live` the driver is the
 * map's own blue dot, which follows the phone's GPS, instead of a pin where the search was made.
 */
export function ServiceMap({ center, pins, height = 220, live = false, onPinPress }: { center: GeoPoint; pins: MapPin[]; height?: number; live?: boolean; /** Called with the pin's id when the driver taps a marker (or its label). */ onPinPress?: (id: string) => void }) {
  const region = useMemo(() => {
    const all = [center, ...pins];
    const lats = all.map((p) => p.lat);
    const lngs = all.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max((maxLat - minLat) * 1.5, 0.02),
      longitudeDelta: Math.max((maxLng - minLng) * 1.5, 0.02),
    };
  }, [center, pins]);

  return (
    <View style={[st.wrap, { height }]}>
      <MapView style={StyleSheet.absoluteFill} provider={PROVIDER_GOOGLE} initialRegion={region} region={region} showsUserLocation toolbarEnabled={false}>
        {live ? null : <Marker coordinate={{ latitude: center.lat, longitude: center.lng }} title="You" pinColor="red" />}
        {pins.map((p) => (
          <Marker key={p.id} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.title} description={p.description} pinColor={p.color || 'blue'} onPress={() => onPinPress?.(p.id)} onCalloutPress={() => onPinPress?.(p.id)} />
        ))}
      </MapView>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: 'hidden', marginBottom: 12 },
});
