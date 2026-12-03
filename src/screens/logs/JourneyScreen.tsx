import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { useFocusEffect } from '@react-navigation/native';
import { colors, font, spacing } from '../../constants/theme';
import { Badge, Button, Card, ChipSelect, Icon, Input, Loader, Notice, OptionGrid, Screen, SectionHeader, confirmDialog } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useNow } from '../../hooks/useNow';
import { useJourneyRoute } from '../../hooks/useJourneyRoute';
import { useLivePosition } from '../../hooks/useLivePosition';
import { JourneyRouteInfo } from '../../components/JourneyRouteInfo';
import { geocodePlace } from '../../services/location';
import { stopSharing } from '../../sharing/liveShareRunner';
import { api } from '../../api/endpoints';
import { repositories } from '../../data';
import { JOURNEY_STATUSES, journeyStatusLabel } from '../../constants/logs';
import { formatDuration, minutesBetween } from '../../utils/dates';
import { formatDateTime } from '../../utils/format';
import type { Journey, JourneyStatus } from '../../types/logs';
import type { GeoPoint, Truck } from '../../types';
import type { MainScreen } from '../../navigation/types';

/** Looks a typed place up. Reports a clear message on the form when it cannot be found. */
async function findPlace(text: string, field: 'origin' | 'destination', setErrors: (e: StartErrors) => void): Promise<GeoPoint | null> {
  try {
    const found = await geocodePlace(text.trim());
    if (found) return { lat: found.lat, lng: found.lng };
    setErrors({ [field]: 'This place could not be found. Try a nearby town or a well-known landmark.' });
  } catch {
    setErrors({ [field]: 'Place search needs internet. Check your connection and try again.' });
  }
  return null;
}

interface StartForm {
  origin: string;
  destination: string;
}
type StartErrors = Partial<Record<keyof StartForm, string>>;

/** Start, update and end a journey. Route and times are what the driver typed / pressed; nothing is tracked. */
export function JourneyScreen({ navigation }: MainScreen<'Journey'>) {
  const { profile } = useAuth();
  const { location, tx } = useApp();
  const userId = profile?.id ?? null;
  const now = useNow(30000);

  const [loading, setLoading] = useState(true);
  const [journey, setJourney] = useState<Journey | null>(null);
  const [past, setPast] = useState<Journey[]>([]);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [truckId, setTruckId] = useState<string | null>(null);
  const [form, setForm] = useState<StartForm>({ origin: '', destination: '' });
  const [errors, setErrors] = useState<StartErrors>({});
  const [busy, setBusy] = useState(false);
  /** Coordinates of the start when it was filled from the phone's GPS (so it is not looked up again). */
  const [originPoint, setOriginPoint] = useState<GeoPoint | null>(null);
  const gps = useLivePosition(!!journey, 15000);
  const routeInfo = useJourneyRoute(userId, journey, gps.position);

  const load = useCallback(async () => {
    if (!userId) return;
    const [active, history, list] = await Promise.all([repositories.journey.getActive(userId), repositories.journey.history(userId), api.trucks().catch(() => [] as Truck[])]);
    setJourney(active);
    setPast(history);
    setTrucks(list);
    setTruckId((cur) => cur ?? (list.find((t) => t.isPrimary) ?? list[0])?.id ?? null);
    setLoading(false);
  }, [userId]);
  useFocusEffect(useCallback(() => {
    load();
  }, [load]));
  useEffect(() => {
    navigation.setOptions({ title: tx('Ongoing Journey') });
  }, [navigation, tx]);

  const setField = (k: keyof StartForm) => (v: string) => {
    if (k === 'origin') setOriginPoint(null);
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const useMyLocation = () => {
    if (!location) return Alert.alert('Location needed', 'Allow location on the Home screen first, or type the place yourself.');
    const text = [location.city, location.state].filter(Boolean).join(', ') || location.address || `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`;
    setField('origin')(text);
    setOriginPoint({ lat: location.lat, lng: location.lng });
  };

  const start = async () => {
    if (!userId) return;
    const e: StartErrors = {};
    if (form.origin.trim().length < 2) e.origin = 'Enter where the journey starts';
    if (form.destination.trim().length < 2) e.destination = 'Enter the destination';
    else if (form.origin.trim().toLowerCase() === form.destination.trim().toLowerCase()) e.destination = 'The destination must be different from the start';
    setErrors(e);
    if (Object.keys(e).length) return;
    const truck = trucks.find((t) => t.id === truckId) ?? null;
    setBusy(true);
    try {
      // Find the real coordinates of both places so a truck route can be calculated. Nothing is guessed.
      const from = originPoint ?? await findPlace(form.origin, 'origin', setErrors);
      const to = await findPlace(form.destination, 'destination', setErrors);
      if (!from || !to) return;
      setJourney(await repositories.journey.start(userId, { origin: form.origin, destination: form.destination, originPoint: from, destinationPoint: to, truckId: truck?.id ?? null, registrationNumber: truck?.registrationNumber ?? null }));
      setForm({ origin: '', destination: '' });
      setOriginPoint(null);
    } catch (err) {
      Alert.alert('Could not start', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: JourneyStatus) => {
    if (!userId || !journey || status === journey.status) return;
    try {
      setJourney(await repositories.journey.updateStatus(userId, status));
    } catch (err) {
      Alert.alert('Could not update', err instanceof Error ? err.message : 'Please try again.');
    }
  };

  const end = () => confirmDialog('End this journey?', 'It will move to your journey history on this phone.', 'End journey', async () => {
    if (!userId) return;
    try {
      const endingId = journey?.id ?? null;
      // Sharing follows the journey: close the link and drop the stored route when the journey ends.
      await stopSharing(userId);
      await repositories.journey.end(userId);
      if (endingId) await repositories.route.clear(userId, endingId);
      await load();
    } catch (err) {
      Alert.alert('Could not end', err instanceof Error ? err.message : 'Please try again.');
    }
  }, true);

  if (loading) return <Loader />;

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <View style={{ marginBottom: spacing.md }}><SourceTag source={['DRIVER', 'LOCAL']} /></View>

      {journey ? (
        <>
          <Card tone="info">
            <View style={st.rowBetween}>
              <Text style={st.route} numberOfLines={2}>{journey.origin} → {journey.destination}</Text>
              <Badge label={journeyStatusLabel(journey.status)} tone={journey.status === 'BREAKDOWN' || journey.status === 'DELAYED' ? 'warning' : 'info'} />
            </View>
            <Text style={st.meta}>{tx('Started')} {formatDateTime(journey.startedAt)}</Text>
            <Text style={st.meta}>{tx('Time since start')}: {formatDuration(minutesBetween(journey.startedAt, now))}</Text>
            {journey.registrationNumber ? <Text style={st.meta}>{journey.registrationNumber}</Text> : null}
          </Card>

          <JourneyRouteInfo route={routeInfo} position={gps} onEditTruck={() => navigation.navigate('TruckForm', routeInfo.truck ? { id: routeInfo.truck.id } : undefined)} />
          <Notice tone="info" icon="information-outline" text="The status below is the one you choose; it is not detected automatically." />
          <Button small title="Open journey map" icon="map-outline" variant="secondary" onPress={() => navigation.navigate('JourneyMap')} style={{ marginBottom: spacing.md }} />

          <OptionGrid label="Update journey status" columns={2} options={JOURNEY_STATUSES} value={journey.status} onChange={changeStatus} />

          <SectionHeader title="Status updates" />
          <Card>
            {[...journey.history].reverse().map((h, i) => (
              <View key={`${h.at}-${i}`} style={st.histRow}>
                <Icon name="circle-small" size={22} color={colors.primary} />
                <Text style={st.histText}>{journeyStatusLabel(h.status)}</Text>
                <Text style={st.histTime}>{formatDateTime(h.at)}</Text>
              </View>
            ))}
          </Card>

          <Button title="Share Live Location" icon="share-variant" variant="accent" onPress={() => navigation.navigate('ShareLocation')} />
          <Button title="End journey" icon="flag-checkered" variant="secondary" onPress={end} style={{ marginTop: spacing.sm }} />
        </>
      ) : (
        <>
          <Notice tone="info" text="Type your starting place and destination, then start the journey. The phone looks the places up on the map so a truck route can be calculated for your truck." />
          <Input label="Starting location" required value={form.origin} onChangeText={setField('origin')} placeholder="e.g. Kolhapur" autoCapitalize="words" error={errors.origin} />
          {location ? <Button small title="Use my current location" icon="crosshairs-gps" variant="ghost" onPress={useMyLocation} style={{ alignSelf: 'flex-start', marginTop: -spacing.sm, marginBottom: spacing.md }} /> : null}
          <Input label="Destination" required value={form.destination} onChangeText={setField('destination')} placeholder="e.g. Pune" autoCapitalize="words" error={errors.destination} />
          {trucks.length > 1 ? <ChipSelect label="Which truck?" options={trucks.map((t) => ({ value: t.id, label: t.registrationNumber }))} value={truckId} onChange={(id: string) => setTruckId(id)} /> : null}
          <Button title="Start journey" icon="play" onPress={start} loading={busy} />
        </>
      )}

      {past.length ? (
        <>
          <SectionHeader title="Past journeys" />
          {past.slice(0, 10).map((j) => (
            <Card key={j.id}>
              <Text style={st.route} numberOfLines={2}>{j.origin} → {j.destination}</Text>
              <Text style={st.meta}>{formatDateTime(j.startedAt)}{j.endedAt ? ` – ${formatDateTime(j.endedAt)}` : ''}</Text>
              {j.endedAt ? <Text style={st.meta}>{tx('Duration')}: {formatDuration(minutesBetween(j.startedAt, Date.parse(j.endedAt)))}</Text> : null}
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  route: { flex: 1, fontSize: font.h3, fontWeight: '800', color: colors.text },
  meta: { fontSize: font.small, color: colors.textMuted, marginTop: 4 },
  histRow: { flexDirection: 'row', alignItems: 'center', minHeight: 34 },
  histText: { flex: 1, fontSize: font.small, fontWeight: '700', color: colors.text },
  histTime: { fontSize: 12, color: colors.textMuted },
});
