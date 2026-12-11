import React, { useState } from 'react';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, ChipSelect, EmptyState, Input, Notice, Screen, SectionHeader } from '../../components/ui';
import { ContactActions, ProviderCard } from '../../components/cards';
import { FoodPlaceCard } from '../food/FoodScreen';
import { NeedLocation } from '../../components/NeedLocation';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { geocodePlace, placeSearchMessage } from '../../services/location';
import { PlaceSearchError } from '../../services/placeSearch';
import type { LocationPayload, RouteSuggestions } from '../../types';
import type { MainScreen } from '../../navigation/types';

const CORRIDORS = [{ value: '2', label: '2 km off route' }, { value: '5', label: '5 km' }, { value: '10', label: '10 km' }];

/** Route-based suggestions. Without a routing API the route is estimated as a straight line – this is shown clearly. */
export function RoutePlannerScreen({ navigation }: MainScreen<'RoutePlanner'>) {
  const { location } = useApp();
  const [dest, setDest] = useState('');
  const [destLoc, setDestLoc] = useState<LocationPayload | null>(null);
  const [corridor, setCorridor] = useState('5');
  const [data, setData] = useState<RouteSuggestions | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'food' | 'mechanics' | 'tyreShops'>('food');

  if (!location) return <NeedLocation />;

  const search = async () => {
    if (dest.trim().length < 3) return Alert.alert('Destination', 'Enter the city or place you are going to.');
    setBusy(true);
    try {
      const d = await geocodePlace(dest.trim());
      if (!d) {
        Alert.alert('Not found', 'Could not find that destination. Try a city name.');
        return;
      }
      setDestLoc(d);
      setData(await api.routeSuggestions([{ lat: location.lat, lng: location.lng }, { lat: d.lat, lng: d.lng }], Number(corridor)));
    } catch (e) {
      Alert.alert('Route search failed', e instanceof PlaceSearchError ? placeSearchMessage(e) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const list = data ? data[tab] : [];
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Input label="Where are you going?" value={dest} onChangeText={setDest} placeholder="e.g. Nashik, Maharashtra" returnKeyType="search" onSubmitEditing={search} />
      <ChipSelect label="Search distance from route" options={CORRIDORS} value={corridor} onChange={setCorridor} />
      <Button title="Find services on my route" icon="routes" onPress={search} loading={busy} />
      {data && destLoc ? (
        <>
          <Notice tone="warning" title="Approximate route" text={`Road routing is not connected yet. Results are along a straight line to ${destLoc.city || destLoc.address || 'your destination'} (~${data.routeKm} km). Actual roads may differ.`} />
          <ChipSelect options={[
            { value: 'food', label: `Food (${data.food.length})` },
            { value: 'mechanics', label: `Mechanics (${data.mechanics.length})` },
            { value: 'tyreShops', label: `Tyre shops (${data.tyreShops.length})` },
          ]} value={tab} onChange={setTab} />
          <SectionHeader title="In order along the route" />
          {list.length === 0 ? <EmptyState title="Nothing listed on this route yet" /> : null}
          {tab === 'food' ? data.food.map((f) => <FoodPlaceCard key={f.id} f={f} onPress={() => navigation.navigate('FoodDetail', { id: f.id })} />) : null}
          {tab !== 'food' ? data[tab].map((p) => (
            <ProviderCard key={p.id} provider={p} onPress={() => (p.type === 'MECHANIC' ? navigation.navigate('MechanicDetail', { id: p.id }) : navigation.navigate('TyreShopDetail', { id: p.id }))}
              footer={<>
                <Text style={{ color: colors.textMuted, marginTop: spacing.xs }}>At ~{p.alongRouteKm} km · {p.offRouteKm} km off route</Text>
                <ContactActions phone={p.phone} location={p.location} label={p.name} />
              </>} />
          )) : null}
        </>
      ) : null}
    </Screen>
  );
}
