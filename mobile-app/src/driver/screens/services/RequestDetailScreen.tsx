import React, { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { useFocusEffect } from '@react-navigation/native';
import { colors, spacing } from '../../constants/theme';
import {
  AuthImage, Badge, Button, Card, confirmDialog, Divider, ErrorState, KeyValue, Loader, Notice, SampleBadge, Screen, SectionHeader, StatusBadge,
} from '../../components/ui';
import { ContactActions, ProviderCard } from '../../components/cards';
import { StatusTimeline } from '../../components/StatusTimeline';
import { DevSimulatorPanel } from '../../components/DevSimulatorPanel';
import { ServiceMap, type MapPin } from '../../components/ServiceMap';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { getJson, setJson } from '../../services/storage';
import { BREAKDOWN_CATEGORIES, labelOf, TYRE_POSITIONS } from '../../constants/options';
import { formatDateTime, formatKm, formatMoney, PAYMENT_LABEL, requestTypeLabel, timeAgo, toneOf } from '../../utils/format';
import { EMERGENCY_HELPLINE } from '../../config/env';
import type { ServiceRequest, ShopResponse } from '../../types';
import type { MainScreen } from '../../navigation/types';

const cacheKey = (id: string) => `sm_cache_request_${id}`;

export function RequestDetailScreen({ route, navigation }: MainScreen<'RequestDetail'>) {
  const { id } = route.params;
  const { isOnline } = useApp();
  const [r, setR] = useState<ServiceRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const apply = useCallback((x: ServiceRequest) => {
    setR(x);
    setStale(false);
    setError(null);
    setLastSync(new Date().toISOString());
    setJson(cacheKey(id), x);
  }, [id]);

  const load = useCallback(async () => {
    try {
      apply(await api.request(id));
    } catch (e) {
      if (isNetworkError(e)) {
        const c = await getJson<ServiceRequest | null>(cacheKey(id), null);
        if (c) {
          setR((cur) => cur ?? c);
          setStale(true);
          return;
        }
      }
      setError(errorMessage(e));
    }
  }, [id, apply]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));
  // Live status: poll while the request is open.
  useEffect(() => {
    if (!r || r.isTerminal) return;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [r, load]);
  useEffect(() => {
    if (r) navigation.setOptions({ title: requestTypeLabel(r.type) });
  }, [r, navigation]);

  const act = async (key: string, fn: () => Promise<ServiceRequest>, okMsg?: string) => {
    setBusy(key);
    try {
      apply(await fn());
      if (okMsg) Alert.alert('Done', okMsg);
    } catch (e) {
      Alert.alert('Action failed', isNetworkError(e) ? 'No internet. Please try again when you are online.' : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (error && !r) return <ErrorState text={error} onRetry={load} />;
  if (!r) return <Loader />;

  const assignment = r.assignment;
  const provider = assignment?.provider;
  const selectedShop = r.shopResponses.find((x) => x.status === 'SELECTED');
  const pins: MapPin[] = [];
  if (assignment?.sharedLocation && provider) pins.push({ id: 'mech', title: provider.name, description: 'Shared location', ...assignment.sharedLocation, color: 'blue' });
  r.shopResponses.forEach((s) => s.shop.location && pins.push({ id: s.id, title: s.shop.name, description: s.status, ...s.shop.location, color: s.status === 'SELECTED' ? 'green' : 'orange' }));

  const selectShop = (s: ShopResponse) => confirmDialog(
    'Select this shop?',
    `${s.shop.name}\n${s.stockQuantity ?? '?'} in stock${s.priceAmount != null ? ` · ${formatMoney(s.priceAmount)} per tyre (quoted by shop)` : ''}\nThe shop will be asked to confirm.`,
    'Select', () => act('select', () => api.selectShop(r.id, s.id)),
  );

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={load} refreshing={false}>
      {/* Status header */}
      <Card tone={toneOf(r.status)}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontWeight: '800', color: colors.textMuted }}>{r.publicId}</Text>
          <Badge label={r.submittedVia === 'APP' ? 'Received by server' : r.submittedVia} tone="success" icon="check-circle" />
        </View>
        <Text style={{ fontSize: 22, fontWeight: '900', color: colors.text, marginTop: spacing.sm }}>{r.statusLabel}</Text>
        <View style={{ marginTop: 6 }}><StatusBadge status={r.status} /></View>
        <Text style={{ color: colors.textMuted, marginTop: spacing.sm }}>
          Created {formatDateTime(r.createdAt)} · {stale ? 'Offline – last updated ' : 'Updated '}{timeAgo(lastSync || r.updatedAt)}
        </Text>
      </Card>
      {stale || !isOnline ? <Notice tone="warning" text="You are offline. This status may be old. It will refresh automatically when you are back online." /> : null}

      {/* No provider found */}
      {r.canRetrySearch ? (
        <Card tone="danger">
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{r.type === 'TYRE' ? 'No tyre shop could help right now' : 'No mechanic is available nearby right now'}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>You can search again in a few minutes, call your fleet owner, or call {EMERGENCY_HELPLINE} if anyone is in danger.</Text>
          <Button title="Search again" icon="refresh" loading={busy === 'retry'} onPress={() => act('retry', () => api.retrySearch(r.id))} style={{ marginTop: spacing.md }} />
          <Button title={`Call ${EMERGENCY_HELPLINE}`} icon="phone" variant="danger" onPress={() => Linking.openURL(`tel:${EMERGENCY_HELPLINE}`)} style={{ marginTop: spacing.sm }} />
        </Card>
      ) : null}

      <DevSimulatorPanel request={r} onUpdated={apply} />

      {r.location && pins.length ? <ServiceMap center={r.location} pins={pins} /> : null}

      {/* Mechanic */}
      {provider ? (
        <>
          <SectionHeader title={r.type === 'TYRE' ? 'Fitting mechanic' : 'Your mechanic'} />
          <ProviderCard provider={provider} footer={
            <View>
              <Divider />
              {assignment.status === 'ASSIGNED' ? <Notice tone="warning" text="Waiting for the mechanic to accept. You will be notified." /> : null}
              <KeyValue label="Service category" value={r.breakdown ? labelOf(BREAKDOWN_CATEGORIES, r.breakdown.category) : 'Tyre fitting'} />
              <KeyValue label="Distance" value={assignment.distanceKm != null ? `${formatKm(assignment.distanceKm)}${assignment.sharedLocation ? ' (live)' : ' (from base)'}` : null} />
              <KeyValue label="Estimated arrival" value={assignment.etaMinutes != null ? `${assignment.etaMinutes} min (from mechanic)` : 'Not shared yet'} />
              <KeyValue label="Mechanic location" value={assignment.sharedLocation ? `Shared ${timeAgo(assignment.sharedLocation.at)}` : 'Not shared'} />
              <ContactActions phone={provider.phone} location={assignment.sharedLocation} label={provider.name} />
              {!r.isTerminal || r.status === 'SERVICE_COMPLETED' ? (
                <Button small title="Messages" icon="message-text" variant="ghost" onPress={() => navigation.navigate('Chat', { id: r.id, publicId: r.publicId })} style={{ marginTop: spacing.sm }} />
              ) : null}
            </View>
          } />
        </>
      ) : r.status === 'SEARCHING_FOR_MECHANIC' ? <Notice tone="warning" text="Searching for the nearest available mechanic…" /> : null}

      {/* Tyre shop responses */}
      {r.type === 'TYRE' ? (
        <>
          <SectionHeader title={selectedShop ? 'Selected tyre shop' : `Shop responses (${r.shopResponses.filter((s) => s.status !== 'PENDING').length}/${r.shopResponses.length})`} />
          {r.status === 'SHOPS_NOTIFIED' ? <Notice tone="warning" text="Nearby shops have been notified. Their stock and price will appear here when they reply." /> : null}
          {(selectedShop ? [selectedShop] : r.shopResponses).map((s) => (
            <Card key={s.id} tone={toneOf(s.status)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text, flex: 1 }}>{s.shop.name}</Text>
                <StatusBadge status={s.status} label={s.status === 'PENDING' ? 'Waiting for reply' : s.status === 'AVAILABLE' ? 'In stock' : s.status.replace(/_/g, ' ')} />
              </View>
              <Text style={{ color: colors.textMuted, marginTop: 4 }}>{formatKm(s.distanceKm)} away · {s.shop.address || ''}</Text>
              {s.shop.isSample ? <View style={{ marginTop: 6 }}><SampleBadge /></View> : null}
              {s.status === 'AVAILABLE' || s.status === 'SELECTED' ? (
                <View style={{ marginTop: spacing.sm }}>
                  <KeyValue label="Stock (reported by shop)" value={s.stockQuantity != null ? `${s.stockQuantity} tyre(s)` : 'Available'} />
                  <KeyValue label="Brands" value={s.brands.join(', ') || null} />
                  <KeyValue label="Price per tyre (quoted)" value={s.priceAmount != null ? formatMoney(s.priceAmount) : 'Not shared'} />
                  {s.note ? <KeyValue label="Note" value={s.note} /> : null}
                </View>
              ) : null}
              <ContactActions phone={s.shop.phone} location={s.shop.location} label={s.shop.name} />
              {r.status === 'SHOP_RESPONSES_RECEIVED' && s.status === 'AVAILABLE' ? (
                <Button title="Select this shop" icon="check-circle" variant="success" loading={busy === 'select'} onPress={() => selectShop(s)} style={{ marginTop: spacing.sm }} />
              ) : null}
            </Card>
          ))}
          {r.tyre ? (
            <Card>
              <Text style={{ fontWeight: '800', color: colors.text }}>Fitting assistance</Text>
              <Text style={{ marginTop: 4, color: colors.text }}>{r.tyre.needsFitting ? 'Yes – fitting mechanic needed' : 'No – tyre only'}</Text>
              {['SHOPS_NOTIFIED', 'SHOP_RESPONSES_RECEIVED', 'SHOP_SELECTED'].includes(r.status) || (r.status === 'REQUEST_CONFIRMED' && !(assignment && assignment.status !== 'ASSIGNED')) ? (
                <Button small variant="secondary" title={r.tyre.needsFitting ? 'I only need the tyre' : 'I need fitting help'} loading={busy === 'fit'}
                  onPress={() => act('fit', () => api.setFitting(r.id, !r.tyre!.needsFitting))} style={{ marginTop: spacing.sm }} />
              ) : null}
              {r.status === 'REQUEST_CONFIRMED' && r.tyre.needsFitting && !assignment ? (
                <Notice tone="warning" text="No fitting mechanic accepted yet. Ask the shop for fitting help, or tap 'I need fitting help' again later to search." />
              ) : null}
            </Card>
          ) : null}
        </>
      ) : null}

      {/* Completion, payment, rating */}
      {r.status === 'SERVICE_COMPLETED' ? (
        <>
          <SectionHeader title="Service completed" />
          <Card tone="success">
            <KeyValue label="Completed at" value={formatDateTime(r.completedAt)} />
            <KeyValue label="Service cost (from provider)" value={r.cost ? formatMoney(r.cost.amount, r.cost.currency) : 'Not shared'} />
            <KeyValue label="Payment" value={PAYMENT_LABEL[r.paymentStatus] || r.paymentStatus} />
            {r.payment ? <KeyValue label="Transaction ref" value={`${r.payment.transactionRef}${r.payment.isDemo ? ' (DEMO)' : ''}`} /> : null}
            {r.driverConfirmedAt ? <KeyValue label="You confirmed" value={formatDateTime(r.driverConfirmedAt)} /> : (
              <Button title="Confirm service is done" icon="check-circle" variant="success" loading={busy === 'confirm'} onPress={() => act('confirm', () => api.confirmCompletion(r.id))} style={{ marginTop: spacing.md }} />
            )}
            {(r.paymentStatus === 'PENDING' || r.paymentStatus === 'FAILED') && r.cost ? (
              <View style={{ marginTop: spacing.md }}>
                <Notice tone="warning" title="DEMO PAYMENT" text="Online payment (UPI) is not connected yet. This records a demo transaction only – no real money is moved. Pay the provider directly as agreed." />
                <Button title={`Record demo payment ${formatMoney(r.cost.amount)}`} icon="cash-multiple" variant="secondary" loading={busy === 'pay'}
                  onPress={() => act('pay', () => api.payDemo(r.id), 'Demo payment recorded. No real money was moved.')} />
              </View>
            ) : null}
            {r.rating ? <KeyValue label="Your rating" value={`${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}`} /> : (
              <Button title="Rate this service" icon="star" onPress={() => navigation.navigate('Feedback', { id: r.id })} style={{ marginTop: spacing.md }} />
            )}
          </Card>
        </>
      ) : null}

      {/* Request details */}
      <SectionHeader title="Request details" />
      <Card>
        <KeyValue label="Type" value={requestTypeLabel(r.type)} />
        {r.breakdown ? <KeyValue label="Problem" value={labelOf(BREAKDOWN_CATEGORIES, r.breakdown.category)} /> : null}
        {r.tyre ? (
          <>
            <KeyValue label="Tyre size" value={r.tyre.tyreSize} />
            <KeyValue label="Damaged / required" value={`${r.tyre.damagedCount} / ${r.tyre.quantityRequired}`} />
            <KeyValue label="Type / tube" value={[r.tyre.tyreType, r.tyre.tubeType].filter(Boolean).join(' · ') || null} />
            <KeyValue label="Position" value={r.tyre.positions.map((p) => labelOf(TYRE_POSITIONS, p)).join(', ') || null} />
            <KeyValue label="Brand preference" value={r.tyre.brandPreference} />
          </>
        ) : null}
        <KeyValue label="Truck" value={r.truck?.registrationNumber} />
        <KeyValue label="Location" value={r.location ? (r.location.address || `${r.location.lat.toFixed(5)}, ${r.location.lng.toFixed(5)}`) : null} />
        <KeyValue label="Location source" value={r.location?.source === 'MANUAL' ? 'Entered manually' : 'GPS'} />
        {r.description ? <KeyValue label="Description" value={r.description} /> : null}
        {r.cancelReason ? <KeyValue label="Cancel reason" value={r.cancelReason} /> : null}
      </Card>
      {r.media.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.md }}>
          {r.media.map((m) => (
            <View key={m.id} style={{ marginRight: spacing.sm, width: 140 }}>
              <AuthImage path={m.url} style={{ width: 140, height: 110, borderRadius: 12 }} />
              {m.description ? <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={2}>{m.description}</Text> : null}
            </View>
          ))}
        </ScrollView>
      ) : null}

      <SectionHeader title="Status" />
      <Card>
        <StatusTimeline type={r.type} status={r.status} history={r.history} needsFitting={r.tyre?.needsFitting} />
      </Card>

      <Button title="Report a problem" icon="alert-circle" variant="ghost" onPress={() => navigation.navigate('Report', { requestId: r.id })} />
      {r.canCancel ? (
        <Button title="Cancel request" icon="close" variant="secondary" loading={busy === 'cancel'} style={{ marginTop: spacing.sm, borderColor: colors.danger }}
          onPress={() => confirmDialog('Cancel this request?', 'The mechanic / shop will be informed. You can raise a new request later.', 'Cancel request',
            () => act('cancel', () => api.cancelRequest(r.id, 'Cancelled by driver')), true)} />
      ) : r.cancelLocked && !r.isTerminal ? (
        <Notice tone="info" title="This request can no longer be cancelled"
          text="Your mechanic has reached you or is less than 1 km away. If the mechanic has not come, or asks you to cancel and pay outside SaarthiMitra, tap Report a problem." />
      ) : null}
    </Screen>
  );
}
