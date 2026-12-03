import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../../components/T';
import { useFocusEffect } from '@react-navigation/native';
import { colors } from '../../constants/theme';
import { Badge, Card, EmptyState, ErrorState, Loader, Notice, Screen } from '../../components/ui';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { formatDateTime, formatMoney } from '../../utils/format';
import type { PaymentRecord } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function PaymentsScreen({ navigation }: MainScreen<'Payments'>) {
  const [items, setItems] = useState<PaymentRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setItems(await api.payments());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  if (error && !items) return <ErrorState text={error} onRetry={load} />;
  if (!items) return <Loader />;
  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={load}>
      <Notice tone="warning" title="Demo payments only" text="UPI payment is not connected yet. Records marked DEMO are test entries – no money was moved." />
      {items.length === 0 ? <EmptyState icon="cash-multiple" title="No payments yet" /> : items.map((p) => (
        <Card key={p.id} onPress={() => navigation.navigate('RequestDetail', { id: p.requestId })} tone={p.status === 'SUCCESS' ? 'success' : 'danger'}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{formatMoney(p.amount, p.currency)}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {p.isDemo ? <Badge label="DEMO" tone="warning" /> : null}
              <Badge label={p.status} tone={p.status === 'SUCCESS' ? 'success' : 'danger'} />
            </View>
          </View>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>{p.publicId} · {formatDateTime(p.at)}</Text>
          <Text style={{ color: colors.textMuted }}>Ref: {p.transactionRef}</Text>
        </Card>
      ))}
    </Screen>
  );
}
