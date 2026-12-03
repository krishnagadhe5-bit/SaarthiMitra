import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';
import { Input } from './ui';
import { useApp } from '../context/AppContext';

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Searchable dropdown. The suggestions are rendered inline right under the input (not in a floating
 * layer), so they scroll with the form and are never hidden behind the keyboard. Pair it with
 * useFormScroll() so the focused field is scrolled into view when the keyboard opens.
 *
 * `allowCustom` lets the driver keep a typed value that is not in the list (e.g. a small town).
 */
export function SearchableSelect({ label, value, onChange, options, error, required, placeholder, allowCustom = false, disabled, disabledHint, onFocus }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  error?: string | null;
  required?: boolean;
  placeholder?: string;
  allowCustom?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  onFocus?: () => void;
}) {
  const { tx } = useApp();
  const [focused, setFocused] = useState(false);
  const q = norm(value);
  const exact = options.some((o) => norm(o) === q);

  const matches = useMemo(() => {
    if (!focused) return [];
    if (!q) return options.slice(0, 8);
    if (exact) return [];
    const starts = options.filter((o) => norm(o).startsWith(q));
    const contains = options.filter((o) => !norm(o).startsWith(q) && norm(o).includes(q));
    return [...starts, ...contains].slice(0, 8);
  }, [focused, q, exact, options]);

  const showCustom = focused && allowCustom && q.length >= 2 && !exact;

  return (
    <View>
      <Input
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        error={error}
        required={required}
        editable={!disabled}
        hint={disabled ? disabledHint : undefined}
        autoCapitalize="words"
        autoCorrect={false}
        onFocus={() => { setFocused(true); onFocus?.(); }}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
      />
      {matches.length > 0 || showCustom ? (
        <View style={st.list} accessibilityRole="menu">
          {matches.map((o) => (
            <Pressable key={o} onPress={() => { onChange(o); setFocused(false); }} style={({ pressed }) => [st.item, pressed && { backgroundColor: colors.background }]} accessibilityRole="menuitem">
              <Text style={st.itemText}>{o}</Text>
            </Pressable>
          ))}
          {showCustom ? (
            <Pressable onPress={() => setFocused(false)} style={st.item} accessibilityRole="menuitem">
              <Text style={[st.itemText, { fontStyle: 'italic' }]}>{tx('Use')} “{value.trim()}”</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  list: { marginTop: -spacing.sm, marginBottom: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  item: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.background },
  itemText: { fontSize: font.body, color: colors.text },
});
