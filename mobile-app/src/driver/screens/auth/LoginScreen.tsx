import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, Alert } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Icon, Input, OfflineBanner } from '../../components/ui';
import { Logo } from '../../components/cards';
import { LanguageSelector } from '../../components/LanguageSelector';
import { startLogin } from '../../auth/emailCode';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { LOCAL_MODE } from '../../local/config';
import { isValidEmail } from '../../utils/format';
import type { AuthScreen } from '../../navigation/types';

export function LoginScreen({ navigation }: AuthScreen<'Login'>) {
  const { t } = useApp();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const address = email.trim().toLowerCase();
    const v = isValidEmail(address) ? null : 'Enter a valid email address';
    setError(v);
    if (v) return;
    setLoading(true);
    try {
      const r = await startLogin(address);
      navigation.navigate('Otp', { email: address, purpose: 'LOGIN', devOtp: r.devOtp, resendAfter: r.resendAfterSeconds, demo: r.channel === 'demo', supabase: r.channel === 'supabase' });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'USER_NOT_FOUND') {
        Alert.alert('New to SaarthiMitra?', 'No account uses this email. New drivers can register. If you already have an account, contact SaarthiMitra support to add your email.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Register', onPress: () => navigation.navigate('Register') },
        ]);
      } else if (e instanceof ApiError && e.code === 'OTP_COOLDOWN') {
        const wait = (e.details as { retryAfter?: number })?.retryAfter ?? 30;
        navigation.navigate('Otp', { email: address, purpose: 'LOGIN', resendAfter: wait });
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
          <Text style={st.subtitle}>Welcome back! Enter your email address to continue.</Text>

          <Input label="Email Address" placeholder="Enter your email address" value={email} onChangeText={(v) => { setEmail(v); if (error) setError(null); }} error={error}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="done" onSubmitEditing={submit} />

          {LOCAL_MODE ? (
            <View style={st.note}>
              <Icon name="information-outline" size={18} color={colors.textMuted} />
              <Text style={st.noteText}>Email is not connected in local mode. A dummy code will be used, so this is not real verification.</Text>
            </View>
          ) : null}

          <Button title={t('continue')} icon="arrow-right" onPress={submit} loading={loading} disabled={!email.trim()} />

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
