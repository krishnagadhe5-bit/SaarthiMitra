import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Button, Card, ErrorState, KeyValue, Loader, Screen, SectionHeader } from '../../components/ui';
import { ContactActions } from '../../components/cards';
import { FoodPlaceCard, ratingText } from './FoodScreen';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { distanceKm, openDirections } from '../../services/location';
import { formatKm } from '../../utils/format';
import type { FoodPlace } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function FoodDetailScreen({ route, navigation }: MainScreen<'FoodDetail'>) {
  const { location, tx } = useApp();
  const [f, setF] = useState<FoodPlace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.foodPlace(route.params.id).then((x) => { setF(x); navigation.setOptions({ title: x.name }); }).catch((e) => setError(errorMessage(e)));
  }, [route.params.id, navigation]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !f) return <ErrorState text={error} onRetry={load} />;
  if (!f) return <Loader />;
  const dist = location ? distanceKm(location, f.location) : null;
  const rating = ratingText(f);
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {f.photoUrl ? (
        <>
          <Image source={{ uri: f.photoUrl }} style={{ width: '100%', height: 180, borderRadius: 12, backgroundColor: colors.neutralSoft }} accessibilityLabel={f.name} />
          {f.photoAttribution ? <Text style={{ fontSize: font.tiny, color: colors.textMuted, marginTop: 4, marginBottom: spacing.md }}>{tx('Photo')}: {f.photoAttribution} · Google Maps</Text> : null}
        </>
      ) : null}
      <FoodPlaceCard f={{ ...f, distanceKm: dist ?? undefined }} />
      <Card>
        {f.foodInfo ? <KeyValue label="Food available" value={f.foodInfo} /> : null}
        <KeyValue label="Address" value={f.address} />
        <KeyValue label="Distance" value={dist != null ? formatKm(dist) : null} />
        {rating ? <KeyValue label="Google Maps rating" value={rating} /> : null}
        {f.openNow != null ? <KeyValue label="Status" value={f.openNow ? 'Open now' : 'Closed now'} /> : null}
        {f.openingHours ? <KeyValue label="Opening hours" value={f.openingHours} /> : null}
        <KeyValue label="Phone" value={f.phone ?? 'Not listed'} />
        <ContactActions phone={f.phone} location={f.location} label={f.name} />
      </Card>
      {f.weekdayHours?.length ? (
        <>
          <SectionHeader title="Opening hours" />
          <Card>{f.weekdayHours.map((h) => <Text key={h} style={{ color: colors.text, marginBottom: 4 }}>{h}</Text>)}</Card>
        </>
      ) : null}
      <Button title="Navigate in Google Maps" icon="navigation-variant" onPress={() => openDirections(f.location, f.name)} />
      {f.googleMapsUri ? <Button title="View on Google Maps" icon="google-maps" variant="secondary" onPress={() => Linking.openURL(f.googleMapsUri as string).catch(() => {})} style={{ marginTop: spacing.sm }} /> : null}
    </Screen>
  );
}
