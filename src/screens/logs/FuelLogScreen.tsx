import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { useFocusEffect } from '@react-navigation/native';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Card, EmptyState, Icon, Loader, Screen, confirmDialog } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { useAuth } from '../../context/AuthContext';
import { repositories } from '../../data';
import { summariseFuel } from '../../utils/fuel';
import { formatDay } from '../../utils/dates';
import { formatMoney } from '../../utils/format';
import type { FuelEntry } from '../../types/logs';
import type { MainScreen } from '../../navigation/types';

/** All fuel entries (newest first) with totals calculated from them. Saved on this phone only. */
export function FuelLogScreen({ navigation }: MainScreen<'FuelLog'>) {
  const { profile } = useAuth();
  const userId = profile?.id ?? null;
  const [entries, setEntries] = useState<FuelEntry[] | null>(null);

  const load = useCallback(async () => {
    if (userId) setEntries(await repositories.fuel.list(userId));
  }, [userId]);
  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const summary = useMemo(() => summariseFuel(entries ?? []), [entries]);

  const remove = (e: FuelEntry) => confirmDialog('Delete this fuel entry?', 'It will be removed from this phone. This cannot be undone.', 'Delete', async () => {
    if (!userId) return;
    try {
      await repositories.fuel.remove(userId, e.id);
      await load();
    } catch (err) {
      Alert.alert('Could not delete', err instanceof Error ? err.message : 'Please try again.');
    }
  }, true);

  if (!entries) return <Loader />;

  return (
    <Screen edges={['left', 'right', 'bottom']} footer={<Button title="Add Fuel" icon="plus" onPress={() => navigation.navigate('FuelEntry')} />}>
      <View style={{ marginBottom: spacing.md }}><SourceTag source={['DRIVER', 'LOCAL']} /></View>

      {entries.length ? (
        <>
          <Card>
            <View style={st.totals}>
              <Stat label="Entries" value={String(summary.entries)} />
              <Stat label="Total litres" value={`${summary.totalLitres} L`} />
              <Stat label="Total spent" value={formatMoney(summary.totalAmount)} />
            </View>
            {summary.averagePricePerLitre != null ? <Text style={st.note}>Average price {formatMoney(summary.averagePricePerLitre)} per litre – calculated from your entries.</Text> : null}
          </Card>

          {entries.map((e) => (
            <Card key={e.id} onPress={() => navigation.navigate('FuelEntry', { id: e.id })}>
              <View style={st.rowBetween}>
                <Text style={st.title} numberOfLines={1}>{e.stationName}</Text>
                <Text style={st.amount}>{formatMoney(e.amount)}</Text>
              </View>
              <Text style={st.meta}>{formatDay(e.date)} · {e.quantityLitres} L · {e.odometerKm.toLocaleString('en-IN')} km</Text>
              {e.registrationNumber ? <Text style={st.meta}>{e.registrationNumber}</Text> : null}
              <View style={st.actions}>
                <Button small title="Edit" icon="pencil" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate('FuelEntry', { id: e.id })} />
                <Button small title="Delete" icon="delete-outline" variant="ghost" style={{ flex: 1 }} onPress={() => remove(e)} />
              </View>
            </Card>
          ))}
        </>
      ) : (
        <EmptyState icon="gas-station-outline" title="No fuel entries yet" text="Add each fill-up to keep your own fuel record. It is saved on this phone." />
      )}
      <View style={st.info}>
        <Icon name="information-outline" size={16} color={colors.textMuted} />
        <Text style={st.infoText}>Fuel prices, mileage and station details are not read from any service. Everything here is what you typed.</Text>
      </View>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={st.statValue}>{value}</Text>
      <Text style={st.statLabel}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  totals: { flexDirection: 'row', gap: spacing.md },
  statValue: { fontSize: font.h3, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  note: { fontSize: 12, color: colors.textMuted, marginTop: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flex: 1, fontSize: font.body, fontWeight: '800', color: colors.text },
  amount: { fontSize: font.body, fontWeight: '800', color: colors.primary },
  meta: { fontSize: font.small, color: colors.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  info: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: spacing.sm },
  infoText: { flex: 1, fontSize: 12, color: colors.textMuted, lineHeight: 17 },
});
