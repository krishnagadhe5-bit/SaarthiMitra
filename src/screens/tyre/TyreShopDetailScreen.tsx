import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../../components/T';
import { colors } from '../../constants/theme';
import { Badge, Button, Card, ErrorState, KeyValue, Loader, Notice, Screen, SectionHeader } from '../../components/ui';
import { ContactActions, ProviderCard } from '../../components/cards';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { formatDateTime, formatKm } from '../../utils/format';
import { distanceKm } from '../../services/location';
import type { Provider } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function TyreShopDetailScreen({ route, navigation }: MainScreen<'TyreShopDetail'>) {
  const { id } = route.params;
  const { location } = useApp();
  const [shop, setShop] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.tyreShop(id).then((x) => { setShop(x); navigation.setOptions({ title: x.name }); }).catch((e) => setError(errorMessage(e)));
  }, [id, navigation]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !shop) return <ErrorState text={error} onRetry={load} />;
  if (!shop) return <Loader />;
  const dist = location && shop.location ? distanceKm(location, shop.location) : null;

  return (
    <Screen edges={['left', 'right', 'bottom']}
      footer={<Button title="Tyre burst? Request a tyre" icon="tire" variant="warning" onPress={() => navigation.navigate('TyreBurst')} />}>
      <ProviderCard provider={{ ...shop, distanceKm: dist ?? undefined }} footer={<ContactActions phone={shop.phone} location={shop.location} label={shop.name} />} />
      <Notice tone="info" text="Stock, tyre sizes and prices are not available for this shop. Please call the shop to confirm before you go." />
      <Card>
        <KeyValue label="Distance" value={dist != null ? formatKm(dist) : null} />
        <KeyValue label="Address" value={shop.address} />
        <KeyValue label="Phone" value={shop.phone} />
        {shop.openingHours ? <KeyValue label="Opening hours" value={shop.openingHours} /> : null}
        {shop.website ? <KeyValue label="Website" value={shop.website} /> : null}
      </Card>

      <SectionHeader title="Tyre sizes listed" />
      <Card>
        {shop.tyreSizes.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{shop.tyreSizes.map((s) => <Badge key={s} label={s} tone="neutral" />)}</View>
        ) : <Text style={{ color: colors.textMuted }}>Not provided.</Text>}
      </Card>

      <SectionHeader title="Brands" />
      <Card>
        {shop.brands.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{shop.brands.map((b) => <Badge key={b} label={b} tone="neutral" />)}</View>
        ) : <Text style={{ color: colors.textMuted }}>Not provided.</Text>}
      </Card>

      <SectionHeader title={`Reviews (${shop.reviews?.length ?? 0})`} />
      {shop.reviews?.length ? shop.reviews.map((r, i) => (
        <Card key={i}>
          <Text style={{ color: colors.secondary, fontSize: 18 }}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</Text>
          {r.comment ? <Text style={{ color: colors.text, marginTop: 4 }}>{r.comment}</Text> : null}
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{formatDateTime(r.at)}</Text>
        </Card>
      )) : <Text style={{ color: colors.textMuted }}>No reviews yet.</Text>}
    </Screen>
  );
}
