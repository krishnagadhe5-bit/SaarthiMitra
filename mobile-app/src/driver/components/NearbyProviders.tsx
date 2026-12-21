import React, { useCallback, useEffect, useState } from 'react';
import { Text } from './T';
import { colors, spacing } from '../constants/theme';
import { Button, EmptyState, ErrorState, Loader, Screen } from './ui';
import { ContactActions, ProviderCard } from './cards';
import { ServiceMap } from './ServiceMap';
import { NeedLocation } from './NeedLocation';
import { DEFAULT_RADIUS, NearbyControls, PlacesSourceNotice } from './NearbyControls';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/client';
import { useApp } from '../context/AppContext';
import type { Provider } from '../types';

/**
 * Location-based discovery of mechanics or tyre shops: map + list sorted by distance, with a radius control.
 * There is deliberately no search-by-name: a driver needs help near where they are.
 */
export function NearbyProviders({ kind, onOpen, footer }: { kind: 'MECHANIC' | 'TYRE_SHOP'; onOpen: (p: Provider) => void; footer?: React.ReactNode }) {
  const { location } = useApp();
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [items, setItems] = useState<Provider[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!location) return;
    setError(null);
    setItems(null);
    try {
      const q = { lat: location.lat, lng: location.lng, radiusKm: radius };
      setItems((kind === 'MECHANIC' ? await api.nearbyMechanics(q) : await api.nearbyTyreShops(q)).items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [location, radius, kind]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data load: results are stored after the call finishes
    load();
  }, [load]);

  if (!location) return <NeedLocation />;
  const what = kind === 'MECHANIC' ? 'mechanics' : 'tyre shops';

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={load} footer={footer}>
      <NearbyControls radius={radius} onRadius={setRadius} />
      {error ? <ErrorState text={error} onRetry={load} />
        : !items ? <Loader />
          : items.length === 0 ? (
            <EmptyState icon={kind === 'MECHANIC' ? 'wrench' : 'tire'} title={`No ${what} found nearby`}
              text={`No ${what} are listed within ${radius} km. Try a larger distance.`}
              action={radius < 50 ? 'Search 50 km' : undefined} onAction={radius < 50 ? () => setRadius(50) : undefined} />
          ) : (
            <>
              <PlacesSourceNotice listed={items.some((p) => p.source === 'SAARTHIMITRA')} />
              <ServiceMap center={location} pins={items.filter((p) => p.location).slice(0, 60).map((p) => ({ id: p.id, title: p.name, ...p.location!, color: kind === 'MECHANIC' ? 'blue' : 'orange' }))} />
              <Text style={{ color: colors.textMuted, marginBottom: spacing.sm }}>{items.length} {what} within {radius} km · nearest first</Text>
              {items.map((p) => (
                <ProviderCard key={p.id} provider={p} onPress={() => onOpen(p)} footer={<ContactActions phone={p.phone} location={p.location} label={p.name} />} />
              ))}
              <Button small title="Refresh list" icon="refresh" variant="ghost" onPress={load} />
            </>
          )}
    </Screen>
  );
}
