import React, { useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from './T';
import { colors, spacing } from '../constants/theme';
import { Button, Card, Icon } from './ui';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/client';
import { useApp } from '../context/AppContext';
import type { ServiceRequest } from '../types';

/**
 * TESTING TOOL – visible only when the backend runs with ENABLE_DEV_SIMULATOR=true (never in production).
 * Lets a tester act as the future Mechanic / Tyre Shop apps for THIS request. Every action is recorded
 * on the server as "SIMULATOR" and shown as "TEST SIMULATION" in the activity log.
 */
export function DevSimulatorPanel({ request, onUpdated }: { request: ServiceRequest; onUpdated: (r: ServiceRequest) => void }) {
  const { serverConfig, location } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  if (!serverConfig?.devSimulatorEnabled || request.isTerminal) return null;

  const run = async (key: string, action: string, data: Record<string, unknown> = {}) => {
    setBusy(key);
    try {
      onUpdated(await api.devSimulate(request.id, action, data));
    } catch (e) {
      Alert.alert('Simulation', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const s = request.status;
  const actions: { key: string; label: string; action: string; data?: Record<string, unknown> }[] = [];
  if (request.type === 'TYRE') {
    if (s === 'SHOPS_NOTIFIED' || s === 'SHOP_RESPONSES_RECEIVED') {
      if (request.shopResponses.some((r) => r.status === 'PENDING')) {
        actions.push({ key: 'stock', label: 'Next shop: in stock (₹18,500)', action: 'shop_respond', data: { available: true, stockQuantity: 4, brands: ['MRF', 'Apollo'], priceAmount: 18500 } });
        actions.push({ key: 'nostock', label: 'Next shop: no stock', action: 'shop_respond', data: { available: false } });
      }
    }
    if (s === 'SHOP_SELECTED') {
      actions.push({ key: 'confirm', label: 'Shop confirms', action: 'shop_confirm', data: { providesFitting: false } });
      if (request.tyre?.needsFitting) actions.push({ key: 'confirmfit', label: 'Shop confirms + does fitting', action: 'shop_confirm', data: { providesFitting: true } });
    }
    if (s === 'REQUEST_CONFIRMED' && request.assignment?.status === 'ASSIGNED') {
      actions.push({ key: 'acc', label: 'Fitting mechanic accepts', action: 'accept' });
      actions.push({ key: 'rej', label: 'Fitting mechanic rejects', action: 'reject' });
    }
    if ((s === 'REQUEST_CONFIRMED' && !request.tyre?.needsFitting) || s === 'FITTING_ASSIGNED') actions.push({ key: 'start', label: 'Start fitting / handover', action: 'start' });
    if (s === 'SERVICE_IN_PROGRESS') actions.push({ key: 'done', label: 'Complete (cost ₹19,200)', action: 'complete', data: { costAmount: 19200 } });
  } else {
    if (s === 'MECHANIC_ASSIGNED') {
      actions.push({ key: 'acc', label: 'Mechanic accepts', action: 'accept' });
      actions.push({ key: 'rej', label: 'Mechanic rejects', action: 'reject' });
    }
    if (s === 'MECHANIC_ACCEPTED') actions.push({ key: 'otw', label: 'Mechanic on the way (ETA 20 min)', action: 'on_the_way', data: { etaMinutes: 20 } });
    if ((s === 'MECHANIC_ACCEPTED' || s === 'MECHANIC_ON_THE_WAY') && location) {
      actions.push({ key: 'loc', label: 'Mechanic shares location (~1.5 km away)', action: 'location', data: { lat: (request.location?.lat ?? location.lat) + 0.0135, lng: request.location?.lng ?? location.lng } });
    }
    if (s === 'MECHANIC_ON_THE_WAY') actions.push({ key: 'arr', label: 'Mechanic arrived', action: 'arrived' });
    if (s === 'MECHANIC_ARRIVED') actions.push({ key: 'start', label: 'Start repair', action: 'start' });
    if (s === 'SERVICE_IN_PROGRESS') actions.push({ key: 'done', label: 'Complete repair (cost ₹1,500)', action: 'complete', data: { costAmount: 1500 } });
  }
  if (!actions.length) return null;

  return (
    <Card style={{ borderWidth: 2, borderColor: colors.warning, borderStyle: 'dashed', backgroundColor: colors.warningSoft }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name="test-tube" size={20} color={colors.warning} />
        <Text style={{ fontWeight: '900', color: colors.text, marginLeft: 6 }}>DEMO CONTROLS – SIMULATED PROVIDER</Text>
      </View>
      <Text style={{ color: colors.text, marginTop: 4, marginBottom: spacing.md, fontSize: 13 }}>
        Mechanic and tyre-shop apps are not built yet. In this demo the request moves forward by itself every few seconds; use these buttons to skip ahead. Nothing here is real.
      </Text>
      {actions.map((a) => (
        <Button key={a.key} small title={a.label} variant="secondary" loading={busy === a.key} disabled={!!busy && busy !== a.key}
          onPress={() => run(a.key, a.action, a.data)} style={{ marginBottom: spacing.sm }} />
      ))}
    </Card>
  );
}
