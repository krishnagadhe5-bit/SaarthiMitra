import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Badge, Button, Card, ChipSelect, Input, Loader, Notice, Screen } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { repositories } from '../../data';
import { FASTAG_RECHARGE_ENABLED } from '../../constants/features';
import { LOW_BALANCE_PRESETS } from '../../constants/logs';
import { parseNumber } from '../../utils/fuel';
import { isLowBalance } from '../../utils/fastag';
import { formatDateTime, formatMoney } from '../../utils/format';
import { DEFAULT_LOW_BALANCE, type FastagInfo } from '../../types/logs';
import type { MainScreen } from '../../navigation/types';

interface FastagForm {
  balance: string;
  threshold: string;
  tagNote: string;
}
type FastagErrors = Partial<Record<keyof FastagForm, string>>;

/** FASTag balance typed by the driver, with a configurable low-balance warning. The real balance is not read. */
export function FastagScreen({ navigation }: MainScreen<'Fastag'>) {
  const { profile } = useAuth();
  const { tx } = useApp();
  const userId = profile?.id ?? null;
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState<FastagInfo | null>(null);
  const [form, setForm] = useState<FastagForm>({ balance: '', threshold: String(DEFAULT_LOW_BALANCE), tagNote: '' });
  const [errors, setErrors] = useState<FastagErrors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!userId) return;
      const info = await repositories.fastag.get(userId);
      setSaved(info);
      setForm({ balance: info.balance != null ? String(info.balance) : '', threshold: String(info.lowBalanceThreshold), tagNote: info.tagNote });
      setLoading(false);
    })();
  }, [userId]);

  const set = (k: keyof FastagForm) => (v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = async () => {
    if (!userId) return;
    const e: FastagErrors = {};
    const balanceText = form.balance.trim();
    const balance = balanceText ? parseNumber(balanceText) : null;
    if (balanceText && (balance == null || balance < 0 || balance > 1000000)) e.balance = 'Enter the balance in rupees';
    const threshold = parseNumber(form.threshold);
    if (threshold == null || threshold < 0 || threshold > 100000) e.threshold = 'Enter the warning amount in rupees';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const next = await repositories.fastag.save(userId, { balance, lowBalanceThreshold: threshold as number, tagNote: form.tagNote });
      setSaved(next);
      Alert.alert('Saved', 'Your FASTag balance and warning level are saved on this phone.');
    } catch (err) {
      Alert.alert('Could not save', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !saved) return <Loader />;
  const low = isLowBalance(saved);

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }} footer={<Button title="Save" icon="check-circle" onPress={save} loading={busy} />}>
      <Card>
        <View style={st.rowBetween}>
          <Text style={st.title}>FASTag balance</Text>
          {low ? <Badge label="Low Balance" tone="warning" icon="alert-outline" /> : null}
        </View>
        <Text style={st.balance}>{saved.balance != null ? formatMoney(saved.balance) : tx('Not entered')}</Text>
        <View style={{ marginTop: spacing.sm }}><SourceTag source={['DRIVER', 'LOCAL']} /></View>
        {saved.updatedAt ? <Text style={st.meta}>{tx('You updated it')}: {formatDateTime(saved.updatedAt)}</Text> : null}
        {FASTAG_RECHARGE_ENABLED ? (
          <Button small title="Recharge" icon="cash-plus" variant="secondary" onPress={() => navigation.navigate('Recharge')} style={{ marginTop: spacing.md, alignSelf: 'flex-start' }} />
        ) : (
          <Button small title="Locked" icon="lock-outline" variant="secondary" disabled onPress={() => undefined} style={{ marginTop: spacing.md, alignSelf: 'flex-start' }} />
        )}
      </Card>

      <Notice tone="info" icon="information-outline" title="Entered by you" text="SaarthiMitra cannot read your real FASTag balance. Type the balance you see in your FASTag app or SMS, and update it after you recharge." />

      <Input label="Current balance (₹)" value={form.balance} onChangeText={set('balance')} placeholder="e.g. 3000" keyboardType="decimal-pad" error={errors.balance} hint="Leave empty if you do not want to enter it." />
      <Input label="Warn me when the balance is below (₹)" value={form.threshold} onChangeText={set('threshold')} keyboardType="number-pad" error={errors.threshold} />
      <ChipSelect options={LOW_BALANCE_PRESETS.map((n) => ({ value: String(n), label: `₹${n}` }))} value={form.threshold} onChange={(v: string) => set('threshold')(v)} />
      <Input label="Tag note (optional)" value={form.tagNote} onChangeText={set('tagNote')} placeholder="e.g. tag number or bank" maxLength={60} />
    </Screen>
  );
}

const st = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { fontSize: font.body, fontWeight: '800', color: colors.text },
  balance: { fontSize: 30, fontWeight: '800', color: colors.text, marginTop: spacing.xs },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs },
});
