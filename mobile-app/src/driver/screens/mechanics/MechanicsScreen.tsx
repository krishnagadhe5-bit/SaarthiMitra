import React from 'react';
import { NearbyProviders } from '../../components/NearbyProviders';
import type { MainScreen } from '../../navigation/types';

/** Find Mechanic: location-based discovery (map + list sorted by distance). */
export function MechanicsScreen({ navigation }: MainScreen<'Mechanics'>) {
  return <NearbyProviders kind="MECHANIC" onOpen={(p) => navigation.navigate('MechanicDetail', { id: p.id })} />;
}
