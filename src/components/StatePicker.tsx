import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './T';
import { colors, spacing } from '../constants/theme';
import { INDIAN_STATES } from '../constants/options';
import { Input, styles } from './ui';

/** Type-ahead state picker (keeps the form short; no long dropdown). */
export function StatePicker({ label, value, onChange, error, required }: { label: string; value: string; onChange: (s: string) => void; error?: string | null; required?: boolean }) {
  const [focused, setFocused] = useState(false);
  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q || INDIAN_STATES.some((s) => s.toLowerCase() === q)) return [];
    return INDIAN_STATES.filter((s) => s.toLowerCase().includes(q)).slice(0, 6);
  }, [value]);
  return (
    <View>
      <Input label={label} value={value} onChangeText={onChange} placeholder="Start typing, e.g. Maha…" error={error} required={required}
        onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 200)} autoCapitalize="words" />
      {focused && matches.length ? (
        <View style={[styles.chips, { marginTop: -spacing.sm, marginBottom: spacing.lg }]}>
          {matches.map((s) => (
            <Pressable key={s} onPress={() => onChange(s)} style={styles.chip}>
              <Text style={[styles.chipText, { color: colors.text }]}>{s}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
