import React, { useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { AuthImage, Badge, Button, Card, ChipSelect, Input, Notice, Screen, SectionHeader } from '../../components/ui';
import { StatePicker } from '../../components/StatePicker';
import { CalendarPicker } from '../../components/CalendarPicker';
import { todayIso } from '../../utils/dates';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { appendImage, pickFromGallery, takePhoto } from '../../services/upload';
import { LICENCE_TYPES } from '../../constants/options';
import { formatDateTime, isValidDate, KYC_LABEL, toneOf } from '../../utils/format';

const KYC_HELP: Record<string, string> = {
  NOT_SUBMITTED: 'Add your licence details and photo, then submit for verification.',
  PENDING_VERIFICATION: 'Submitted. The SaarthiMitra team will review your licence. This is a manual check, not a government database check.',
  VERIFIED: 'Your licence has been reviewed and approved by the SaarthiMitra team.',
  REJECTED: 'Your licence was rejected. Check the remarks, correct the details and submit again.',
  RESUBMISSION_REQUIRED: 'Details changed or more information needed. Please check and submit again.',
};

export function LicenceScreen() {
  const { profile, setProfile, refreshProfile } = useAuth();
  const { serverConfig } = useApp();
  const l = profile?.licence;
  const [f, setF] = useState({ number: l?.number ?? '', type: l?.type ?? '', issuingState: l?.issuingState ?? '', expiryDate: l?.expiryDate ?? '' });
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!profile) return null;
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const kyc = profile.kyc.status;

  const validate = () => {
    const e: Record<string, string | null> = {};
    const num = f.number.toUpperCase().trim();
    if (!/^[A-Z0-9 -]{8,20}$/.test(num)) e.number = 'Enter a valid licence number (e.g. MH12 20110012345)';
    if (!f.type) e.type = 'Choose licence type';
    if (!f.issuingState.trim()) e.issuingState = 'Enter issuing state';
    if (!isValidDate(f.expiryDate)) e.expiryDate = 'Choose the expiry date';
    else if (f.expiryDate < new Date().toISOString().slice(0, 10)) e.expiryDate = 'This licence has expired';
    setErrors(e);
    return !Object.values(e).some(Boolean);
  };

  const saveDetails = async () => {
    if (!validate()) return false;
    setBusy('save');
    try {
      setProfile(await api.updateMe({ licence: { number: f.number.toUpperCase().trim(), type: f.type, issuingState: f.issuingState.trim(), expiryDate: f.expiryDate } }));
      return true;
    } catch (e) {
      Alert.alert('Could not save', errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const upload = async (docType: 'LICENCE_FRONT' | 'LICENCE_BACK', camera: boolean) => {
    const img = camera ? await takePhoto() : (await pickFromGallery())[0];
    if (!img) return;
    setBusy(docType);
    try {
      const form = new FormData();
      appendImage(form, 'file', img);
      form.append('docType', docType);
      setProfile(await api.uploadDocument(form));
    } catch (e) {
      Alert.alert('Upload failed', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!(await saveDetails())) return;
    setBusy('submit');
    try {
      setProfile(await api.submitKyc());
      Alert.alert('Submitted', 'Your licence has been submitted for verification.');
    } catch (e) {
      Alert.alert('Cannot submit yet', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const latest = (t: string) => profile.documents.find((d) => d.docType === t);
  const docBlock = (t: 'LICENCE_FRONT' | 'LICENCE_BACK', label: string) => {
    const d = latest(t);
    return (
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{label}</Text>
          {d ? <Badge label={KYC_LABEL[d.status] || d.status} tone={toneOf(d.status)} /> : <Badge label="Not uploaded" tone="neutral" />}
        </View>
        {d ? (
          <>
            <AuthImage path={d.url} style={{ width: '100%', height: 160, borderRadius: 12, marginTop: spacing.sm }} />
            <Text style={{ color: colors.textMuted, marginTop: 4 }}>Uploaded {formatDateTime(d.createdAt)}</Text>
          </>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
          <Button small title="Camera" icon="camera" variant="secondary" loading={busy === t} disabled={!!busy} onPress={() => upload(t, true)} style={{ flex: 1 }} />
          <Button small title="Gallery" icon="image" variant="secondary" disabled={!!busy} onPress={() => upload(t, false)} style={{ flex: 1 }} />
        </View>
      </Card>
    );
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={() => refreshProfile().catch(() => {})}>
      <Card tone={toneOf(kyc)}>
        <Text style={{ fontSize: 13, color: colors.textMuted }}>Verification status</Text>
        <View style={{ marginTop: 6 }}><Badge label={KYC_LABEL[kyc]} tone={toneOf(kyc)} icon={kyc === 'VERIFIED' ? 'check-decagram' : undefined} /></View>
        <Text style={{ marginTop: spacing.sm, color: colors.text }}>{KYC_HELP[kyc]}</Text>
        {profile.kyc.remarks ? <Text style={{ marginTop: 6, color: colors.textMuted }}>Remarks: {profile.kyc.remarks}</Text> : null}
      </Card>

      <SectionHeader title="Licence details" />
      <Input label="Driving licence number" required value={f.number} onChangeText={set('number')} autoCapitalize="characters" error={errors.number} />
      <ChipSelect label="Licence type" required options={LICENCE_TYPES} value={f.type} onChange={set('type')} error={errors.type} />
      <StatePicker label="Issuing state" required value={f.issuingState} onChange={set('issuingState')} error={errors.issuingState} />
      <CalendarPicker label="Expiry date" required value={f.expiryDate} onChange={set('expiryDate')} minDate={todayIso()} error={errors.expiryDate} />
      <Button title="Save details" variant="secondary" icon="content-save" loading={busy === 'save'} disabled={!!busy} onPress={saveDetails} />

      <SectionHeader title="Licence photos" />
      {docBlock('LICENCE_FRONT', 'Front side (required)')}
      {docBlock('LICENCE_BACK', 'Back side (optional)')}

      {kyc !== 'VERIFIED' && kyc !== 'PENDING_VERIFICATION' ? (
        <Button title="Submit for verification" icon="send" loading={busy === 'submit'} disabled={!!busy} onPress={submit} style={{ marginTop: spacing.md }} />
      ) : null}

      {serverConfig?.devSimulatorEnabled && kyc === 'PENDING_VERIFICATION' ? (
        <Card style={{ borderWidth: 2, borderColor: colors.warning, borderStyle: 'dashed', marginTop: spacing.lg }}>
          <Notice tone="warning" title="TESTING TOOLS" text="Admin review is not built yet. Simulate the reviewer's decision for testing. Marked as [SIMULATED REVIEW]." />
          {(['VERIFIED', 'REJECTED', 'RESUBMISSION_REQUIRED'] as const).map((d) => (
            <Button key={d} small title={`Simulate: ${KYC_LABEL[d]}`} variant="secondary" style={{ marginBottom: spacing.sm }}
              onPress={async () => {
                try {
                  await api.devKycDecision(d);
                  await refreshProfile();
                } catch (e) {
                  Alert.alert('Simulation', errorMessage(e));
                }
              }} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
