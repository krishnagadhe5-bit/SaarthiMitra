import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, Alert } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Icon, OfflineBanner } from '../../components/ui';
import { Logo } from '../../components/cards';
import { LanguageSelector } from '../../components/LanguageSelector';
import { COUNTRY_CODE, PhoneField, validateIndianMobile } from '../../components/PhoneField';
import { api } from '../../api/endpoints';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { LOCAL_MODE } from '../../local/config';
import type { AuthScreen } from '../../navigation/types';

export function LoginScreen({ navigation }: AuthScreen<'Login'>) {
  const { t } = useApp();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const v = validateIndianMobile(phone);
    setError(v);
    if (v) return;
    setLoading(true);
    try {
      const r = await api.sendOtp(COUNTRY_CODE, phone, 'LOGIN');
      navigation.navigate('Otp', { countryCode: COUNTRY_CODE, phone, purpose: 'LOGIN', devOtp: r.devOtp, resendAfter: r.resendAfterSeconds });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'USER_NOT_FOUND') {
        Alert.alert('New to SaarthiMitra?', 'No account was found for this number. Please register first.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Register', onPress: () => navigation.navigate('Register') },
        ]);
      } else if (e instanceof ApiError && e.code === 'OTP_COOLDOWN') {
        const wait = (e.details as { retryAfter?: number })?.retryAfter ?? 30;
        navigation.navigate('Otp', { countryCode: COUNTRY_CODE, phone, purpose: 'LOGIN', resendAfter: wait });
      } else setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <OfflineBanner />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
          <View style={st.topBar}>
            <LanguageSelector />
          </View>

          <View style={st.brand}>
            <Logo size={84} stacked />
            <Text style={st.tagline}>{t('tagline')}</Text>
          </View>

          <Text style={st.title}>Log in</Text>
          <Text style={st.subtitle}>Welcome back! Enter your mobile number to continue.</Text>

          <PhoneField label="Mobile Number" value={phone} onChange={(v) => { setPhone(v); if (error) setError(null); }} error={error} onSubmit={submit} />

          {LOCAL_MODE ? (
            <View style={st.note}>
              <Icon name="information-outline" size={18} color={colors.textMuted} />
              <Text style={st.noteText}>SMS OTP is not connected yet. A dummy OTP will be used, so this is not real verification.</Text>
            </View>
          ) : null}

          <Button title={t('continue')} icon="arrow-right" onPress={submit} loading={loading} disabled={phone.length < 10} />

          <View style={st.register}>
            <Text style={st.registerText}>New to SaarthiMitra?</Text>
            <Text style={st.registerLink} onPress={() => navigation.navigate('Register')} accessibilityRole="link">Register as a new driver</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  topBar: { flexDirection: 'row', justifyContent: 'flex-end' },
  brand: { alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.xl },
  tagline: { color: colors.textMuted, marginTop: spacing.sm, fontStyle: 'italic', textAlign: 'center' },
  title: { fontSize: font.h1, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 15, color: colors.textMuted, marginTop: 4, marginBottom: spacing.xl, lineHeight: 21 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: spacing.lg },
  noteText: { flex: 1, fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  register: { alignItems: 'center', marginTop: spacing.xl, gap: 4 },
  registerText: { color: colors.textMuted, fontSize: 15 },
  registerLink: { color: colors.primary, fontSize: 16, fontWeight: '800', textDecorationLine: 'underline', paddingVertical: 8 },
});
