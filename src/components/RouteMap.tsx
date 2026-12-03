import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { colors, radius } from '../constants/theme';
import { regionFor } from '../routing/routeProgress';
import type { GeoPoint } from '../types';

export interface RouteMapHandle {
  /** Centre on the truck's current position. */
  recenter: () => void;
  /** Show the whole route (or the start and destination when there is no route line). */
  fitRoute: () => void;
  zoomBy: (factor: number) => void;
}

export interface RouteMapProps {
  /** Route line from the truck-routing provider (empty when there is no route). */
  points: GeoPoint[];
  origin?: GeoPoint | null;
  destination?: GeoPoint | null;
  /** The phone's real GPS position. */
  position?: GeoPoint | null;
  /** Pixel height, or 'fill' to take all the space the parent gives it. */
  height?: number | 'fill';
  /** false = a small non-interactive preview. */
  interactive?: boolean;
  showZoomControls?: boolean;
  ref?: React.Ref<RouteMapHandle>;
}

/**
 * Google map showing the truck's position, the destination and the route line. Only real data is drawn:
 * nothing appears for a position or a route that does not exist.
 */
export function RouteMap({ points, origin, destination, position, height = 140, interactive = false, showZoomControls = false, ref }: RouteMapProps) {
  const mapRef = useRef<MapView>(null);
  const regionRef = useRef<{ latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number } | null>(null);

  const targets = useCallback((): GeoPoint[] => {
    const list: GeoPoint[] = points.length ? points : [];
    if (!list.length) {
      if (origin) list.push(origin);
      if (destination) list.push(destination);
    }
    if (position) list.push(position);
    return list;
  }, [points, origin, destination, position]);

  const fit = useCallback(() => {
    const list = targets();
    if (!list.length || !mapRef.current) return;
    mapRef.current.fitToCoordinates(list.map((p) => ({ latitude: p.lat, longitude: p.lng })), { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false });
  }, [targets]);

  useImperativeHandle(ref, () => ({
    recenter: () => {
      if (position) mapRef.current?.animateToRegion({ latitude: position.lat, longitude: position.lng, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 400);
    },
    fitRoute: fit,
    zoomBy: (factor: number) => {
      const r = regionRef.current ?? regionFor(targets());
      if (!r) return;
      mapRef.current?.animateToRegion({ ...r, latitudeDelta: r.latitudeDelta * factor, longitudeDelta: r.longitudeDelta * factor }, 250);
    },
  }), [position, fit, targets]);

  // Fit the route when it first appears (not on every GPS update, so the driver's own panning is respected).
  const hasRoute = points.length > 1;
  useEffect(() => {
    if (hasRoute) fit();
  }, [hasRoute, fit]);

  const initial = regionFor(targets());
  if (!initial) return <View style={[st.empty, height === 'fill' ? { flex: 1 } : { height }]} />;

  return (
    <View style={[st.wrap, height === 'fill' ? { flex: 1 } : { height }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_GOOGLE}
        initialRegion={initial}
        onRegionChangeComplete={(r) => { regionRef.current = r; }}
        onMapReady={fit}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
        zoomControlEnabled={showZoomControls}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        rotateEnabled={interactive}
        pitchEnabled={false}
        pointerEvents={interactive ? 'auto' : 'none'}
      >
        {points.length > 1 ? <Polyline coordinates={points.map((p) => ({ latitude: p.lat, longitude: p.lng }))} strokeColor={colors.primary} strokeWidth={5} /> : null}
        {origin ? <Marker coordinate={{ latitude: origin.lat, longitude: origin.lng }} title="Start" pinColor="green" /> : null}
        {destination ? <Marker coordinate={{ latitude: destination.lat, longitude: destination.lng }} title="Destination" pinColor="orange" /> : null}
      </MapView>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.neutralSoft },
  empty: { borderRadius: radius.md, backgroundColor: colors.neutralSoft },
});
