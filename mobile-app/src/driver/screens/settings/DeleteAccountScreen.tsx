import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Card, Icon, Input, Notice, Screen } from '../../components/ui';
import { api } from '../../api/endpoints';
import { ApiError, errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { MainScreen } from '../../navigation/types';

type Step = 'warn' | 'otp' | 'final';

const LOSSES = [
  'You will lose access to your account and cannot log in to it again unless you register anew.',
  'Your personal information (name, email, address, photo, licence, trucks and documents) is deleted or anonymised.',
  'A service request in progress or an open support case must be finished first.',
  'Some records, such as completed service requests, payments and audit entries, are kept without your personal details where the law or our business records require it.',
];

/** Delete Account: warning, OTP check, final confirmation. Nothing is deleted until the last button is pressed. */
export function DeleteAccountScreen({ navigation }: MainScreen<'DeleteAccount'>) {
  const { profile, signOut } = useAuth();
  const [step, setStep] = useState<Step>('warn');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | undefined>();
  const [byEmail, setByEmail] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.deletionSendOtp();
      setDevOtp(r.devOtp);
      setByEmail(r.channel === 'email');
      setWait(r.resendAfterSeconds);
      setOtp('');
      setStep('otp');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!/^\d{6}$/.test(otp)) { setError('Enter all 6 digits'); return; }
    setBusy(true);
    setError(null);
    try {
      await api.deletionVerifyOtp(otp);
      setStep('final');
    } catch (e) {
      setOtp('');
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.deletionConfirm();
      if (r.status !== 'DELETED') throw new Error('The server did not confirm the deletion. Please try again.');
      setDone(true);
      Alert.alert('Account deleted', 'Your SaarthiMitra account deletion request has been successfully processed.');
      await signOut(); // clears tokens and cached data and returns to the login screen
    } catch (e) {
      // A 401 right after a successful delete means the account is already gone; the session handler signs out.
      if (!(e instanceof ApiError && e.status === 401)) setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) return null;

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <View style={st.hero}>
        <View style={st.heroIcon}><Icon name="trash-can-outline" size={32} color={colors.danger} /></View>
        <Text style={st.title}>
          {step === 'warn' ? 'Are you sure you want to delete your SaarthiMitra account?'
            : step === 'otp' ? 'Confirm it is you' : 'Final confirmation'}
        </Text>
      </View>

      {step === 'warn' ? (
        <>
          <Card>
            {LOSSES.map((t) => (
              <View key={t} style={st.row}>
                <Icon name="alert-circle-outline" size={18} color={colors.warning} style={{ marginTop: 2 }} />
                <Text style={st.rowText}>{t}</Text>
              </View>
            ))}
          </Card>
          {error ? <Notice tone="danger" text={error} /> : null}
          <Button title="Continue" variant="danger" icon="arrow-right" loading={busy} onPress={sendCode} />
          <Button title="Cancel" variant="ghost" onPress={() => navigation.goBack()} style={{ marginTop: spacing.sm }} />
        </>
      ) : null}

      {step === 'otp' ? (
        <>
          <Text style={st.body}>{byEmail ? `We sent a 6-digit code to ${profile?.email}.` : `We sent a 6-digit code to +91 ${profile?.phone}.`} Enter it to prove this account is yours. The code is valid for {byEmail ? 10 : 5} minutes.</Text>
          {devOtp ? <Notice tone="warning" title={byEmail ? 'No email was sent' : 'No SMS was sent'} text={byEmail ? `This is a test code, not real verification: ${devOtp}.` : `SMS is not connected yet, so your code is ${devOtp}.`} /> : null}
          <Input label="Verification code" value={otp} onChangeText={(s) => { setOtp(s.replace(/\D/g, '').slice(0, 6)); setError(null); }} keyboardType="number-pad" maxLength={6} error={error ?? undefined} />
          <Button title="Verify" loading={busy} onPress={verify} />
          <Button title={wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'} variant="ghost" disabled={wait > 0 || busy} onPress={sendCode} style={{ marginTop: spacing.sm }} />
          <Button title="Cancel" variant="ghost" onPress={() => navigation.goBack()} />
        </>
      ) : null}

      {step === 'final' ? (
        <>
          <Notice tone="danger" title="This cannot be undone" text="Your account will be deleted now. You will be logged out on this phone, and your personal information will be removed or anonymised as described earlier." />
          {error ? <Notice tone="danger" text={error} /> : null}
          <Button title="Yes, delete my account" variant="danger" icon="trash-can-outline" loading={busy} onPress={confirm} />
          <Button title="Cancel" variant="ghost" onPress={() => navigation.goBack()} style={{ marginTop: spacing.sm }} />
        </>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { alignItems: 'center', marginBottom: spacing.md },
  heroIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  title: { fontSize: font.h3, fontWeight: '800', color: colors.text, textAlign: 'center' },
  body: { fontSize: font.body, color: colors.textMuted, marginBottom: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  rowText: { flex: 1, fontSize: font.small, color: colors.text },
});
