import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, radius, spacing } from '../constants/theme';
import { SOURCE_INFO } from '../constants/logs';
import type { InfoSource } from '../types/logs';
import { Icon } from './ui';

interface SourceTagProps {
  /** One or more sources, e.g. ['DRIVER', 'LOCAL'] = typed by the driver and stored on this phone. */
  source: InfoSource | InfoSource[];
}

/**
 * Small tags that say where information comes from: the phone's own sensors, something the driver typed,
 * data stored on this phone, or a feature that is waiting for an external service.
 */
export function SourceTag({ source }: SourceTagProps) {
  const list = Array.isArray(source) ? source : [source];
  return (
    <View style={st.row}>
      {list.map((s) => {
        const info = SOURCE_INFO[s];
        const awaiting = s === 'AWAITING';
        return (
          <View key={s} style={[st.tag, awaiting && st.awaiting]}>
            <Icon name={info.icon} size={12} color={awaiting ? colors.warningText : colors.textMuted} />
            <Text style={[st.text, awaiting && { color: colors.warningText }]}>{info.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.neutralSoft },
  awaiting: { backgroundColor: colors.warningSoft },
  text: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
});
