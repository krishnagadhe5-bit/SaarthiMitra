import React from 'react';
import { Button } from '../../components/ui';
import { NearbyProviders } from '../../components/NearbyProviders';
import type { MainScreen } from '../../navigation/types';

/** Nearby tyre shops: location-based discovery (map + list sorted by distance). */
export function TyreShopsScreen({ navigation }: MainScreen<'TyreShops'>) {
  return (
    <NearbyProviders kind="TYRE_SHOP" onOpen={(p) => navigation.navigate('TyreShopDetail', { id: p.id })}
      footer={<Button title="Tyre burst? Request a tyre" icon="tire" variant="warning" onPress={() => navigation.navigate('TyreBurst')} />} />
  );
}
