import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, radius, spacing } from '../constants/theme';
import type { RouteMapHandle, RouteMapProps } from './RouteMap';

export type { RouteMapHandle, RouteMapProps };

/** Browser preview fallback: the interactive Google map is available in the mobile app. */
export function RouteMap({ height = 140 }: RouteMapProps) {
  return (
    <View style={[st.box, height === 'fill' ? { flex: 1 } : { height }]}>
      <Text style={st.text}>The route map is available in the mobile app.</Text>
    </View>
  );
}

const st = StyleSheet.create({
  box: { backgroundColor: colors.infoSoft, borderRadius: radius.md, padding: spacing.lg, justifyContent: 'center' },
  text: { color: colors.info, fontWeight: '600' },
});
