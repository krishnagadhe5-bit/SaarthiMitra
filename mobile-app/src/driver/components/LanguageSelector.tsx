import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, radius, spacing } from '../constants/theme';
import { Icon } from './ui';
import { useApp } from '../context/AppContext';
import type { Lang } from '../types';

const OPTIONS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी' },
  { value: 'mr', label: 'मराठी' },
];

/**
 * Compact language picker: a small globe + current language that opens a bottom sheet with
 * English / हिंदी / मराठी. The choice is applied immediately and saved on the phone (AppContext.setLang).
 * Used on the login screen and in Settings.
 */
export function LanguageSelector({ style }: { style?: object }) {
  const { lang, setLang } = useApp();
  const [open, setOpen] = useState(false);
  const current = OPTIONS.find((o) => o.value === lang)?.label ?? 'English';

  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Language: ${current}`} hitSlop={8}
        style={({ pressed }) => [st.pill, pressed && { opacity: 0.8 }, style]}>
        <Icon name="web" size={18} color={colors.text} />
        <Text style={st.pillText}>{current}</Text>
        <Icon name="chevron-down" size={18} color={colors.textMuted} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={st.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close">
          <Pressable style={st.sheet} onPress={() => undefined}>
            <View style={st.handle} />
            <Text style={st.title}>Language</Text>
            {OPTIONS.map((o) => {
              const on = o.value === lang;
              return (
                <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  onPress={() => { setLang(o.value); setOpen(false); }}
                  style={[st.option, on && st.optionOn]}>
                  <Text style={[st.optionText, on && { fontWeight: '800', color: colors.primary }]}>{o.label}</Text>
                  {on ? <Icon name="check" size={22} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const st = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 40, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start' },
  pillText: { fontSize: 14, fontWeight: '700', color: colors.text },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, paddingBottom: spacing.xl },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: spacing.sm },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, paddingHorizontal: spacing.md, borderRadius: radius.md, marginTop: spacing.xs },
  optionOn: { backgroundColor: colors.primaryLight },
  optionText: { fontSize: 18, color: colors.text },
});
