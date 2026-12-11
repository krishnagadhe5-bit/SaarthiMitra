import React, { useCallback, useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Badge, Button, Card, ChipSelect, EmptyState, ErrorState, Icon, Loader, Notice, SampleBadge, Screen, SearchBar } from '../../components/ui';
import { ServiceMap } from '../../components/ServiceMap';
import { NeedLocation } from '../../components/NeedLocation';
import { DEFAULT_RADIUS, NearbyControls, PlacesSourceNotice } from '../../components/NearbyControls';
import { ContactActions } from '../../components/cards';
import { api } from '../../api/endpoints';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { CUISINES, FOOD_KINDS, labelOf } from '../../constants/options';
import type { Option } from '../../constants/options';
import { formatKm } from '../../utils/format';
import type { FoodPlace } from '../../types';
import type { MainScreen } from '../../navigation/types';

type FoodSource = 'GOOGLE' | 'OSM';

const CATEGORIES: Option[] = [
  { value: 'ALL', label: 'All' },
  { value: 'RESTAURANT', label: 'Restaurant', icon: 'silverware-fork-knife' },
  { value: 'DHABA', label: 'Dhaba', icon: 'food-drumstick' },
  { value: 'HOTEL', label: 'Hotel', icon: 'bed-outline' },
  { value: 'CAFE', label: 'Café', icon: 'coffee' },
  { value: 'FAST_FOOD', label: 'Fast food', icon: 'hamburger' },
];

/** "★ 4.3 (1,204)" – only when Google returned a rating. */
export const ratingText = (f: FoodPlace): string | null => (f.rating != null ? `★ ${f.rating.toFixed(1)}${f.ratingCount != null ? ` (${f.ratingCount.toLocaleString('en-IN')})` : ''}` : null);

export function FoodPlaceCard({ f, onPress, actions }: { f: FoodPlace; onPress?: () => void; actions?: boolean }) {
  const { tx } = useApp();
  const rating = ratingText(f);
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {f.photoUrl ? (
          <Image source={{ uri: f.photoUrl }} style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: colors.neutralSoft }} accessibilityLabel={f.name} />
        ) : (
          <View style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="food" size={26} color={colors.success} />
          </View>
        )}
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{f.name}</Text>
          <Text style={{ color: colors.textMuted }}>
            {tx(FOOD_KINDS[f.kind] || f.kind)}{f.distanceKm != null ? ` · ${tx(`${formatKm(f.distanceKm)} away`)}` : ''}{f.alongRouteKm != null ? ` · at ~${f.alongRouteKm} km on route` : ''}
          </Text>
          {rating ? <Text style={{ color: colors.text, fontWeight: '700', marginTop: 2 }}>{rating}</Text> : null}
        </View>
      </View>
      {f.address ? <Text style={{ color: colors.textMuted, marginTop: 6 }} numberOfLines={2}>{f.address}</Text> : null}
      {f.cuisines.length ? <Text style={{ color: colors.text, marginTop: 6 }}>{f.cuisines.map((c) => tx(labelOf(CUISINES, c))).join(', ')}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {f.isSample ? <SampleBadge /> : null}
        {f.openNow != null ? <Badge label={f.openNow ? 'Open now' : 'Closed now'} tone={f.openNow ? 'success' : 'danger'} /> : null}
        {f.source === 'OSM' ? <Badge label="OpenStreetMap" tone="neutral" icon="map-outline" /> : null}
        {f.source === 'GOOGLE' ? <Badge label="Google Maps" tone="info" icon="google-maps" /> : null}
        {f.verificationStatus === 'VERIFIED' ? <Badge label="Verified" tone="success" icon="check-decagram" /> : <Badge label="Not verified" tone="neutral" />}
        {f.truckParking ? <Badge label="Truck parking" tone="info" /> : null}
      </View>
      {actions ? <ContactActions phone={f.phone} location={f.location} label={f.name} /> : null}
    </Card>
  );
}

/**
 * Food Nearby. Places come from Google Maps (Places API) around the driver's real GPS position, with search by
 * name, a category filter, a distance filter and a map whose markers open the place. If Google Places is not
 * configured the screen says what is missing; it never shows made-up results.
 */
export function FoodScreen({ navigation }: MainScreen<'Food'>) {
  const { location, tx } = useApp();
  const [source, setSource] = useState<FoodSource>('GOOGLE');
  const [category, setCategory] = useState('ALL');
  const [cuisine, setCuisine] = useState('ALL');
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<FoodPlace[] | null>(null);
  const [error, setError] = useState<{ message: string; notConfigured: boolean } | null>(null);

  // Search by name: wait until the driver stops typing (saves Google requests and cost).
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim().length >= 3 ? typed.trim() : ''), 600);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(async () => {
    if (!location) return;
    setError(null);
    setItems(null);
    try {
      const r = await api.nearbyFood({
        lat: location.lat, lng: location.lng, radiusKm: radius, source,
        ...(source === 'GOOGLE' ? { category, q: search } : { cuisine: cuisine === 'ALL' ? undefined : cuisine }),
      });
      setItems(r.items);
    } catch (e) {
      setError({ message: errorMessage(e), notConfigured: e instanceof ApiError && e.code === 'PLACES_NOT_CONFIGURED' });
    }
  }, [location, radius, source, category, cuisine, search]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data load: results are stored after the call finishes
    load();
  }, [load]);

  if (!location) return <NeedLocation />;
  const open = (id: string) => navigation.navigate('FoodDetail', { id });

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={load}>
      <NearbyControls radius={radius} onRadius={setRadius} />
      {source === 'GOOGLE' ? (
        <>
          <SearchBar value={typed} onChangeText={setTyped} placeholder="Search by restaurant or place name" />
          <ChipSelect label="Category" options={CATEGORIES} value={category} onChange={setCategory} />
        </>
      ) : <ChipSelect label="Cuisine" options={CUISINES} value={cuisine} onChange={setCuisine} />}

      {error ? (
        error.notConfigured ? (
          <>
            <Notice tone="warning" icon="key-alert-outline" title="Nearby food search is not available" text={error.message} />
            <Button title="Show OpenStreetMap places instead" icon="map-outline" variant="secondary" onPress={() => setSource('OSM')} />
          </>
        ) : <ErrorState text={error.message} onRetry={load} />
      ) : !items ? <Loader />
        : items.length === 0 ? (
          <EmptyState icon="food-off" title="No food places found" text={search ? `No places named “${search}” were found within ${radius} km.` : `No matching food places were found within ${radius} km. Try a larger distance or another category.`}
            action={radius < 50 ? 'Search 50 km' : undefined} onAction={radius < 50 ? () => setRadius(50) : undefined} />
        ) : (
          <>
            {source === 'OSM' ? <PlacesSourceNotice /> : <Text style={{ fontSize: font.tiny, color: colors.textMuted, marginBottom: spacing.sm }}>{tx('Places and ratings from')} Google Maps</Text>}
            <ServiceMap center={location} onPinPress={open} pins={items.slice(0, 60).map((f) => ({ id: f.id, title: f.name, ...f.location, color: 'green' }))} />
            <Text style={{ color: colors.textMuted, marginBottom: spacing.sm }}>{items.length} places within {radius} km · nearest first</Text>
            {items.map((f) => <FoodPlaceCard key={f.id} f={f} actions onPress={() => open(f.id)} />)}
            <Button small title="Refresh list" icon="refresh" variant="ghost" onPress={load} />
          </>
        )}
      {source === 'OSM' ? <Button small title="Use Google Maps places" icon="google-maps" variant="ghost" onPress={() => setSource('GOOGLE')} /> : null}
    </Screen>
  );
}
