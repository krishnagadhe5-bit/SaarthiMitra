import React, { useState } from 'react';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, ChipSelect, Input, Notice, Screen } from '../../components/ui';
import { errorMessage } from '../../api/client';
import { runOrQueue } from '../../services/offlineQueue';
import { REPORT_CATEGORIES } from '../../constants/options';
import type { MainScreen } from '../../navigation/types';

export function ReportScreen({ route, navigation }: MainScreen<'Report'>) {
  const requestId = route.params?.requestId;
  const [category, setCategory] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ category?: string; description?: string }>({});
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const e: typeof errors = {};
    if (!category) e.category = 'Choose the type of problem';
    if (description.trim().length < 10) e.description = 'Please describe the problem (at least 10 characters)';
    setErrors(e);
    if (e.category || e.description) return;
    setSaving(true);
    try {
      const r = await runOrQueue('Problem report', 'POST', '/reports', { requestId: requestId ?? null, category, description: description.trim() });
      Alert.alert(r.queued ? 'Saved on phone' : 'Report submitted', r.queued ? 'It will be sent when you are online.' : 'The SaarthiMitra team will review your report.');
      navigation.goBack();
    } catch (err) {
      Alert.alert('Could not submit', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} footer={<Button title="Submit report" icon="send" onPress={submit} loading={saving} />}>
      {requestId ? <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>This report will be linked to your service request.</Text> : null}
      <ChipSelect label="What went wrong?" required options={REPORT_CATEGORIES} value={category} onChange={setCategory} error={errors.category} />
      <Input label="Details" required value={description} onChangeText={setDescription} multiline maxLength={1000} error={errors.description}
        style={{ minHeight: 120, textAlignVertical: 'top' }} />
      <Notice tone="info" text="Reports are confidential and reviewed by the SaarthiMitra team." />
    </Screen>
  );
}
