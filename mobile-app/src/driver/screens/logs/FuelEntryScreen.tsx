import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, ChipSelect, ErrorState, Input, Loader, Notice, Screen, confirmDialog } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { CalendarPicker } from '../../components/CalendarPicker';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { api } from '../../api/endpoints';
import { repositories } from '../../data';
import { previousOdometer, validateFuelForm, type FuelFormErrors, type FuelFormText } from '../../utils/fuel';
import { todayIso } from '../../utils/dates';
import type { FuelEntry } from '../../types/logs';
import type { Truck } from '../../types';
import type { MainScreen } from '../../navigation/types';

/** Add a fuel entry, or edit / delete an existing one. Saved on this phone only. */
export function FuelEntryScreen({ route, navigation }: MainScreen<'FuelEntry'>) {
  const editId = route.params?.id;
  const { profile } = useAuth();
  const { tx } = useApp();
  const userId = profile?.id ?? null;

  const [form, setForm] = useState<FuelFormText>({ date: todayIso(), quantity: '', amount: '', odometer: '', station: '' });
  const [errors, setErrors] = useState<FuelFormErrors>({});
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [truckId, setTruckId] = useState<string | null>(null);
  const [all, setAll] = useState<FuelEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(!!editId);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = (k: keyof FuelFormText) => (v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  useEffect(() => {
    (async () => {
      const list = await api.trucks().catch(() => [] as Truck[]);
      setTrucks(list);
      if (!userId) return;
      const entries = await repositories.fuel.list(userId);
      setAll(entries);
      if (editId) {
        const e = entries.find((x) => x.id === editId);
        if (!e) setMissing(true);
        else {
          setForm({ date: e.date, quantity: String(e.quantityLitres), amount: String(e.amount), odometer: String(e.odometerKm), station: e.stationName });
          setTruckId(e.truckId);
        }
        setLoading(false);
      } else {
        const primary = list.find((t) => t.isPrimary) ?? list[0];
        setTruckId(primary?.id ?? null);
        if (entries[0]) setForm((p) => ({ ...p, station: entries[0].stationName })); // most drivers refill at the same place
      }
    })();
  }, [editId, userId]);

  const truck = trucks.find((t) => t.id === truckId) ?? null;
  const odo = Number(form.odometer);
  const prev = Number.isFinite(odo) && form.odometer.trim() ? previousOdometer(all, form.date, editId, truck?.id ?? null) : null;
  const lowerThanBefore = prev != null && Number.isFinite(odo) && odo < prev;

  const persist = useCallback(async (value: NonNullable<ReturnType<typeof validateFuelForm>['value']>) => {
    if (!userId) return;
    setSaving(true);
    try {
      await repositories.fuel.save(userId, { ...value, truckId: truck?.id ?? null, registrationNumber: truck?.registrationNumber ?? null }, editId);
      navigation.goBack();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }, [userId, truck, editId, navigation]);

  const save = useCallback(() => {
    if (!userId) return;
    const result = validateFuelForm(form);
    setErrors(result.errors);
    const value = result.value;
    if (!value) return;
    // A reading below this truck's earlier one is almost always a typing mistake: it is saved only when confirmed.
    if (lowerThanBefore) {
      Alert.alert('Odometer lower than before', `This truck's earlier entry says ${prev} km. Check the reading. Save it only if the odometer was replaced or reset.`, [
        { text: 'Check again', style: 'cancel' },
        { text: 'Save anyway', style: 'destructive', onPress: () => { persist(value); } },
      ]);
      return;
    }
    persist(value);
  }, [userId, form, lowerThanBefore, prev, persist]);

  const remove = () => confirmDialog('Delete this fuel entry?', 'It will be removed from this phone. This cannot be undone.', 'Delete', async () => {
    if (!userId || !editId) return;
    try {
      await repositories.fuel.remove(userId, editId);
      navigation.goBack();
    } catch (e) {
      Alert.alert('Could not delete', e instanceof Error ? e.message : 'Please try again.');
    }
  }, true);

  if (loading) return <Loader />;
  if (missing) return <ErrorState text="This fuel entry no longer exists." onRetry={() => navigation.goBack()} />;

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}
      footer={<Button title={editId ? 'Save changes' : 'Save entry'} icon="check-circle" onPress={() => save()} loading={saving} />}>
      <View style={{ marginBottom: spacing.md }}><SourceTag source={['DRIVER', 'LOCAL']} /></View>

      {trucks.length > 1 ? (
        <ChipSelect label="Which truck?" options={trucks.map((t) => ({ value: t.id, label: t.registrationNumber }))} value={truckId} onChange={(id: string) => setTruckId(id)} />
      ) : trucks.length === 1 ? (
        <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>{tx('Truck')}: {trucks[0].registrationNumber}</Text>
      ) : null}

      <CalendarPicker label="Date" required value={form.date} onChange={set('date')} maxDate={todayIso()} error={errors.date} />
      <Input label="Fuel quantity (litres)" required value={form.quantity} onChangeText={set('quantity')} placeholder="e.g. 120" keyboardType="decimal-pad" error={errors.quantity} />
      <Input label="Amount paid (₹)" required value={form.amount} onChangeText={set('amount')} placeholder="e.g. 11250" keyboardType="decimal-pad" error={errors.amount} />
      <Input label="Odometer reading (km)" required value={form.odometer} onChangeText={set('odometer')} placeholder="e.g. 40500" keyboardType="number-pad" error={errors.odometer} />
      {lowerThanBefore ? <Notice tone="warning" text={`This reading is lower than this truck's earlier entry (${prev} km). Please check it.`} /> : null}
      <Input label="Fuel station name" required value={form.station} onChangeText={set('station')} placeholder="e.g. HP Petrol Pump, Kini" autoCapitalize="words" error={errors.station} />

      {editId ? <Button title="Delete entry" icon="delete-outline" variant="ghost" onPress={remove} style={{ marginTop: spacing.sm }} /> : null}
    </Screen>
  );
}
