import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, radius, spacing } from '../../constants/theme';
import { Button, Input, Notice, Screen } from '../../components/ui';
import { resendCode, verifyCode } from '../../auth/emailCode';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { LOCAL_MODE } from '../../local/config';
import type { AuthScreen } from '../../navigation/types';

const LEN = 6;

export function OtpScreen({ route, navigation }: AuthScreen<'Otp'>) {
  const { email, purpose, demo, supabase } = route.params;
  const channel = supabase ? 'supabase' : undefined;
  const { t } = useApp();
  const { signIn } = useAuth();
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState(route.params.devOtp);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [left, setLeft] = useState(route.params.resendAfter || 30);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const verify = async (code = otp) => {
    if (demo ? !code.trim() : code.length !== LEN) {
      setError(demo ? 'Enter the demo password' : 'Enter all 6 digits');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const r = await verifyCode(email, code, purpose, channel);
      await signIn({ accessToken: r.accessToken, refreshToken: r.refreshToken }, r.isNewUser);
    } catch (e) {
      setOtp('');
      if (e instanceof ApiError && e.code === 'REGISTRATION_MISSING') navigation.navigate('Register');
      else setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    try {
      const r = await resendCode(email, purpose, channel);
      setDevOtp(r.devOtp);
      setLeft(r.resendAfterSeconds);
      setOtp('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'OTP_COOLDOWN') setLeft((e.details as { retryAfter?: number })?.retryAfter ?? 30);
      setError(errorMessage(e));
    } finally {
      setResending(false);
    }
  };

  // Demo accounts (listed on the server) sign in with the demo password; no email is sent to them.
  if (demo) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Notice tone="info" icon="information-outline" title="Demo login" text={`${email} is a demo account. Enter the demo password to continue. No email was sent.`} />
        <Input label="Demo password" value={otp} onChangeText={(s) => { setOtp(s); setError(null); }} secureTextEntry autoCapitalize="none" autoCorrect={false}
          autoFocus error={error ?? undefined} onSubmitEditing={() => verify()} />
        <Button title={t('verify')} icon="check-circle" onPress={() => verify()} loading={loading} style={{ marginTop: spacing.lg }} />
        <Button title="Change email" variant="ghost" onPress={() => navigation.goBack()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Text style={st.info}>We sent a 6-digit code to {email}. It is valid for 10 minutes. Check your spam folder too.</Text>
      {devOtp ? (
        <>
          <Notice tone="warning" icon="information-outline" title={LOCAL_MODE ? 'Dummy code – not real verification' : 'Test code – not real verification'}
            text={LOCAL_MODE ? `Local mode sends no email. Use the dummy code ${devOtp}.` : `No email was sent. Your test code is ${devOtp}.`} />
          {LOCAL_MODE ? <Button small title="Fill dummy code" variant="secondary" onPress={() => { setOtp(devOtp); verify(devOtp); }} style={{ marginBottom: spacing.md }} /> : null}
        </>
      ) : null}
      <Text style={st.label}>{t('enterCode')}</Text>
      <Pressable onPress={() => inputRef.current?.focus()} style={st.boxes} accessibilityLabel="Verification code input">
        {Array.from({ length: LEN }).map((_, i) => (
          <View key={i} style={[st.box, otp.length === i && st.boxActive, !!error && { borderColor: colors.danger }]}>
            <Text style={st.digit}>{otp[i] ?? ''}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput
        ref={inputRef}
        value={otp}
        onChangeText={(s) => {
          const v = s.replace(/\D/g, '').slice(0, LEN);
          setOtp(v);
          if (v.length === LEN) verify(v);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LEN}
        autoFocus
        style={st.hidden}
      />
      {error ? <Text style={st.error}>{error}</Text> : null}
      <Button title={t('verify')} icon="check-circle" onPress={() => verify()} loading={loading} style={{ marginTop: spacing.lg }} />
      <Button
        title={left > 0 ? `${t('resendCode')} in ${left}s` : t('resendCode')}
        variant="ghost"
        disabled={left > 0}
        loading={resending}
        onPress={resend}
        style={{ marginTop: spacing.sm }}
      />
      <Button title="Change email" variant="ghost" onPress={() => navigation.goBack()} />
    </Screen>
  );
}

const st = StyleSheet.create({
  info: { fontSize: font.body, color: colors.textMuted, marginBottom: spacing.lg },
  label: { fontSize: font.body, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  boxes: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  box: { flex: 1, maxWidth: 52, height: 58, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  boxActive: { borderColor: colors.accent },
  digit: { fontSize: 24, fontWeight: '800', color: colors.text },
  hidden: { position: 'absolute', opacity: 0, height: 1, width: 1 },
  error: { color: colors.danger, marginTop: spacing.md, fontSize: 15 },
});
