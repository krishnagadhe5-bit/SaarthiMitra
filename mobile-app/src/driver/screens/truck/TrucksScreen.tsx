import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Button, EmptyState, ErrorState, Loader, Notice, Screen } from '../../components/ui';
import { TruckCard } from '../../components/cards';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { getJson, setJson, KEYS } from '../../services/storage';
import type { Truck } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function TrucksScreen({ navigation }: MainScreen<'Trucks'>) {
  const [trucks, setTrucks] = useState<Truck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const t = await api.trucks();
      setTrucks(t);
      setCached(false);
      setError(null);
      setJson(KEYS.trucksCache, t);
    } catch (e) {
      if (isNetworkError(e)) {
        const c = await getJson<Truck[] | null>(KEYS.trucksCache, null);
        if (c) {
          setTrucks(c);
          setCached(true);
          return;
        }
      }
      setError(errorMessage(e));
    }
  }, []);
  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  if (error && !trucks) return <ErrorState text={error} onRetry={load} />;
  if (!trucks) return <Loader />;
  return (
    <Screen edges={['left', 'right', 'bottom']} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
      footer={<Button title="Add truck" icon="plus" onPress={() => navigation.navigate('TruckForm')} />}>
      {cached ? <Notice tone="warning" text="Showing saved truck list (offline)." /> : null}
      {trucks.length === 0 ? (
        <EmptyState icon="truck" title="No truck added" text="Add your truck so mechanics and tyre shops know what help you need." />
      ) : trucks.map((t) => <TruckCard key={t.id} truck={t} onPress={() => navigation.navigate('TruckForm', { id: t.id })} />)}
    </Screen>
  );
}
