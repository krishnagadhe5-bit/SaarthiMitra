import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, View } from 'react-native';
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
import { useLivePosition } from '../../hooks/useLivePosition';
import { LOCAL_MODE } from '../../local/config';
import { googleMapsSearchUrl } from '../../routing/externalMaps';
import { distanceKm } from '../../services/location';
import { CUISINES, FOOD_KINDS, labelOf } from '../../constants/options';
import type { Option } from '../../constants/options';
import { formatKm } from '../../utils/format';
import type { FoodPlace } from '../../types';
import type { MainScreen } from '../../navigation/types';

const CATEGORIES: Option[] = [
  { value: 'ALL', label: 'All' },
  { value: 'RESTAURANT', label: 'Restaurant', icon: 'silverware-fork-knife' },
  { value: 'DHABA', label: 'Dhaba', icon: 'food-drumstick' },
  { value: 'HOTEL', label: 'Hotel', icon: 'bed-outline' },
  { value: 'CAFE', label: 'Café', icon: 'coffee' },
  { value: 'FAST_FOOD', label: 'Fast food', icon: 'hamburger' },
];

/** "★ 4.3 (1,204)" – only when the source returned a rating (OpenStreetMap has none). */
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

/** What "Find … in Google Maps" searches for. */
const GOOGLE_WORDS: Record<string, string> = { ALL: 'dhaba', DHABA: 'dhaba', RESTAURANT: 'restaurant', HOTEL: 'hotel restaurant', CAFE: 'cafe', FAST_FOOD: 'fast food' };
/** The list is searched again once the driver has moved this far. */
const MOVED_KM = 1;

/**
 * Food Nearby: a map with the driver's live position, shown at once, and the food places around it. The places come
 * from the SaarthiMitra server's own copy of free map data (local mode: OpenStreetMap). While the driver is on the
 * move the list follows. When the list cannot be loaded the map stays, the screen says so and offers Retry; it never
 * shows made-up results. Google Maps can be opened for the same search, free of charge.
 */
export function FoodScreen({ navigation }: MainScreen<'Food'>) {
  const { location, isOnline, refreshLocation, tx } = useApp();
  const [category, setCategory] = useState('ALL');
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<FoodPlace[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const shown = useRef(''); // the filters of the list on screen
  const chosenByHand = location?.source === 'MANUAL';
  const live = useLivePosition(!!location && !chosenByHand);

  const moved = !!location && !!live.position && distanceKm(location, live.position) >= MOVED_KM;
  useEffect(() => {
    if (moved) refreshLocation(false);
  }, [moved, live.updatedAt, refreshLocation]);

  // Search by name: wait until the driver stops typing.
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim().length >= 2 ? typed.trim() : ''), 500);
    return () => clearTimeout(t);
  }, [typed]);

  const fetchList = useCallback(async (fresh: boolean) => {
    if (!location) return;
    const mine = ++latest.current; // only the newest search may update the screen
    const filters = `${radius}|${category}|${search}`;
    const following = !fresh && shown.current === filters; // only the position changed: keep the list until the new one is here
    setError(null);
    if (!following) setItems(null);
    try {
      const r = await api.nearbyFood({ lat: location.lat, lng: location.lng, radiusKm: radius, category, q: search, fresh });
      if (mine !== latest.current) return;
      setItems(r.items);
      setTruncated(!!r.truncated);
      shown.current = filters;
    } catch (e) {
      if (mine !== latest.current || following) return;
      shown.current = '';
      const offline = e instanceof ApiError && e.isNetworkError && !isOnline;
      setError(offline ? 'You are offline. Connect to the internet to find food places near you.' : errorMessage(e));
    }
  }, [location, radius, category, search, isOnline]);
  const load = useCallback(() => fetchList(false), [fetchList]);
  const refresh = useCallback(() => fetchList(true), [fetchList]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data load: results are stored after the call finishes
    load();
  }, [load]);

  const pins = useMemo(() => (items ?? []).slice(0, 60).map((f) => ({ id: f.id, title: f.name, ...f.location, color: f.kind === 'DHABA' ? 'orange' : 'green' })), [items]);

  if (!location) return <NeedLocation />;
  const open = (id: string) => navigation.navigate('FoodDetail', { id });
  const openGoogleMaps = () => Linking.openURL(googleMapsSearchUrl(search || GOOGLE_WORDS[category] || 'dhaba', chosenByHand ? location : null)).catch(() => {});

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={refresh}>
      <NearbyControls radius={radius} onRadius={setRadius} />
      <ServiceMap center={location} live={live.status === 'ok'} height={260} onPinPress={open} pins={pins} />
      {chosenByHand ? null : (
        <Text style={{ color: colors.textMuted, marginBottom: spacing.sm }}>
          {live.status === 'ok' ? 'Live location is on: the blue dot moves with you.'
            : live.status === 'denied' || live.status === 'unavailable' ? 'Live location is off. Allow location and turn on GPS to see yourself move.'
              : 'Finding your live location…'}
        </Text>
      )}
      <Button small title={category === 'ALL' || category === 'DHABA' ? 'Find dhabas in Google Maps' : 'Search in Google Maps'} icon="google-maps" variant="secondary" onPress={openGoogleMaps} style={{ marginBottom: spacing.lg }} />
      <SearchBar value={typed} onChangeText={setTyped} placeholder="Search by restaurant or place name" />
      <ChipSelect label="Category" options={CATEGORIES} value={category} onChange={setCategory} />

      {error ? <ErrorState text={error} onRetry={load} />
        : !items ? <Loader text={tx(LOCAL_MODE ? 'Searching OpenStreetMap. The free service can take up to a minute.' : 'Finding food places near you…')} />
        : items.length === 0 ? (
          <EmptyState icon="food-off" title="No food places found" text={search ? `No places named “${search}” were found within ${radius} km.` : `No matching food places were found within ${radius} km. Try a larger distance or another category.`}
            action={radius < 50 ? 'Search 50 km' : undefined} onAction={radius < 50 ? () => setRadius(50) : undefined} />
        ) : (
          <>
            {LOCAL_MODE ? <PlacesSourceNotice /> : <Notice tone="info" text="These places come from free public map data and are not verified by SaarthiMitra. Some may have closed or moved, so please call before you go." />}
            <Text style={{ color: colors.textMuted, marginBottom: spacing.sm }}>{items.length} places within {radius} km · nearest first</Text>
            {truncated ? <Notice tone="info" text={LOCAL_MODE ? 'This area has very many places, so only part of it could be checked. Choose a shorter distance for a complete list.' : 'Showing the 200 nearest places. Choose a category or type a name to find others.'} /> : null}
            {items.map((f) => <FoodPlaceCard key={f.id} f={f} actions onPress={() => open(f.id)} />)}
            <Button small title="Refresh list" icon="refresh" variant="ghost" onPress={refresh} />
          </>
        )}
      <Text style={{ fontSize: font.tiny, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'center' }}>{tx(LOCAL_MODE ? 'Map data © OpenStreetMap contributors' : 'Places: Overture Maps Foundation, overturemaps.org')}</Text>
    </Screen>
  );
}
