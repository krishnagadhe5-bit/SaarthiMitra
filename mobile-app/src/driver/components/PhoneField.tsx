import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';
import { useApp } from '../context/AppContext';

/** India-only mobile number: fixed flag + +91 and a 10-digit input. */
export const COUNTRY_CODE = '+91';

/** Strips everything but digits and a duplicated country code / leading zero, keeping at most 10 digits. */
export function cleanIndianMobile(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  if (d.length > 10 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
}

export function validateIndianMobile(phone: string): string | null {
  if (!phone) return 'Enter your mobile number';
  if (!/^[6-9]\d{9}$/.test(phone)) return 'Enter a valid 10-digit mobile number';
  return null;
}

export function PhoneField({ label, value, onChange, error, required, autoFocus, onSubmit }: {
  label: string; value: string; onChange: (v: string) => void; error?: string | null; required?: boolean; autoFocus?: boolean; onSubmit?: () => void;
}) {
  const { tx } = useApp();
  // Typing a character that is cleaned away (an 11th digit, ".", "-", a space) leaves the saved value
  // unchanged, so React skips the re-render and the bad character stays on screen for a moment. Bumping
  // this counter forces the re-render that puts the cleaned text back at once.
  const [, refresh] = React.useState(0);
  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Text style={st.label}>{label}{required ? <Text style={{ color: colors.danger }}> *</Text> : null}</Text>
      <View style={[st.wrap, !!error && { borderColor: colors.danger }]}>
        <View style={st.code} accessibilityLabel="India country code plus 91">
          <Text style={st.flag}>🇮🇳</Text>
          <Text style={st.codeText}>{COUNTRY_CODE}</Text>
        </View>
        <View style={st.divider} />
        <TextInput
          value={value}
          onChangeText={(s) => {
            const clean = cleanIndianMobile(s);
            onChange(clean);
            if (clean === value) refresh((n) => n + 1);
          }}
          placeholder={tx('Enter 10-digit mobile number')}
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          maxLength={value.length >= 10 ? 10 : 14}
          autoComplete="tel"
          textContentType="telephoneNumber"
          autoFocus={autoFocus}
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          accessibilityLabel={label}
          style={st.input}
        />
      </View>
      {error ? <Text style={st.error}>{error}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  label: { fontSize: font.body, fontWeight: '700', color: colors.text, marginBottom: 6 },
  wrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, minHeight: 56 },
  code: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md },
  flag: { fontSize: 22 },
  codeText: { fontSize: 17, fontWeight: '700', color: colors.text },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginVertical: 10 },
  input: { flex: 1, minWidth: 0, fontSize: 18, color: colors.text, paddingHorizontal: spacing.md, minHeight: 54, letterSpacing: 0.5 },
  error: { color: colors.danger, fontSize: font.small, marginTop: 4 },
});
