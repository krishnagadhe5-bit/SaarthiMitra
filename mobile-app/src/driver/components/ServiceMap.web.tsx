import React from 'react';
import { Linking, Pressable, StyleSheet } from 'react-native';
import { Text } from './T';
import { colors, radius, spacing } from '../constants/theme';
import type { GeoPoint } from '../types';

export interface MapPin extends GeoPoint {
  id: string;
  title: string;
  description?: string;
  color?: string;
}

/** Web preview fallback: native maps are not available in the browser. */
export function ServiceMap({ center, pins }: { center: GeoPoint; pins: MapPin[]; height?: number; live?: boolean; onPinPress?: (id: string) => void }) {
  return (
    <Pressable onPress={() => Linking.openURL(`https://maps.google.com/?q=${center.lat},${center.lng}`)} style={st.box}>
      <Text style={st.text}>Map preview is available in the mobile app. {pins.length} place(s) nearby. Tap to open Google Maps.</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  box: { backgroundColor: colors.infoSoft, borderRadius: radius.lg, padding: spacing.lg, marginBottom: 12 },
  text: { color: colors.info, fontWeight: '600' },
});
