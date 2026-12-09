import React, { useEffect, useState } from 'react';
import { FASTAG_RECHARGE_ENABLED } from '../../constants/features';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Badge, Button, Card, ChipSelect, Icon, Input, Notice, Screen, SectionHeader } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { RECHARGE_AMOUNTS } from '../../constants/logs';
import type { MainScreen } from '../../navigation/types';

/** Payment methods that will exist once a payment provider is integrated. All are unavailable today. */
const METHODS: { key: string; label: string; icon: 'bank' | 'qrcode-scan' | 'credit-card-outline' }[] = [
  { key: 'upi', label: 'UPI', icon: 'qrcode-scan' },
  { key: 'card', label: 'Debit / credit card', icon: 'credit-card-outline' },
  { key: 'netbanking', label: 'Net banking', icon: 'bank' },
];

/**
 * Recharge interface. A real recharge needs a payment provider, which is not integrated, so nothing here can
 * move money and no success message is ever shown. The driver is pointed to the app they already use.
 */
export function RechargeScreen({ navigation }: MainScreen<'Recharge'>) {
  const [amount, setAmount] = useState('1000');

  // Locked: this screen is never shown while FASTag recharge is not enabled.
  useEffect(() => {
    if (!FASTAG_RECHARGE_ENABLED) navigation.goBack();
  }, [navigation]);
  if (!FASTAG_RECHARGE_ENABLED) return null;

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <Notice tone="warning" icon="timer-sand" title="Recharge is unavailable" text="A real FASTag recharge needs a payment provider, which is not integrated yet. No payment can be made from this screen and no money is moved." />

      <Card>
        <View style={st.rowBetween}>
          <Text style={st.title}>Recharge amount</Text>
          <SourceTag source="AWAITING" />
        </View>
        <Input label="Amount (₹)" value={amount} onChangeText={(s) => setAmount(s.replace(/[^\d]/g, '').slice(0, 6))} keyboardType="number-pad" />
        <ChipSelect options={RECHARGE_AMOUNTS.map((n) => ({ value: String(n), label: `₹${n}` }))} value={amount} onChange={(v: string) => setAmount(v)} />
      </Card>

      <SectionHeader title="Payment method" />
      <Card>
        {METHODS.map((m, i) => (
          <View key={m.key} style={[st.method, i > 0 && st.divider]} accessibilityState={{ disabled: true }}>
            <Icon name={m.icon} size={22} color={colors.textMuted} />
            <Text style={st.methodText}>{m.label}</Text>
            <Badge label="Unavailable" tone="neutral" />
          </View>
        ))}
      </Card>

      <Button title="Recharge unavailable" icon="lock-outline" disabled onPress={() => undefined} />

      <Notice tone="info" icon="information-outline" title="What you can do now" text="Recharge in your FASTag issuer's app or website. Then come back and update the balance you see, so the low-balance warning stays correct." />
      <Button title="Update my balance" icon="pencil" variant="secondary" onPress={() => navigation.replace('Fastag')} />
    </Screen>
  );
}

const st = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.sm },
  title: { fontSize: font.body, fontWeight: '800', color: colors.text },
  method: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.md, opacity: 0.7 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  methodText: { flex: 1, fontSize: font.body, color: colors.text },
});
