import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, Card, ChipSelect, ErrorState, Input, KeyValue, Loader, Notice, Screen, SectionHeader } from '../../components/ui';
import { ContactActions, ProviderCard } from '../../components/cards';
import { api } from '../../api/endpoints';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { BREAKDOWN_CATEGORIES, labelOf } from '../../constants/options';
import { formatDateTime, formatKm, uid } from '../../utils/format';
import { distanceKm } from '../../services/location';
import type { Provider } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function MechanicDetailScreen({ route, navigation }: MainScreen<'MechanicDetail'>) {
  const { id } = route.params;
  const { location, serverConfig } = useApp();
  const [m, setM] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [clientRequestId] = useState(uid);

  const load = useCallback(() => {
    api.mechanic(id).then((x) => { setM(x); navigation.setOptions({ title: x.name }); }).catch((e) => setError(errorMessage(e)));
  }, [id, navigation]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !m) return <ErrorState text={error} onRetry={load} />;
  if (!m) return <Loader />;
  const dist = location && m.location ? distanceKm(location, m.location) : null;

  const submit = async () => {
    if (!category) return Alert.alert('Choose problem', 'Select what kind of help you need.');
    if (!location) return Alert.alert('Location needed', 'Allow location so the mechanic can find you.');
    setSending(true);
    try {
      const r = await api.requestMechanic({ mechanicId: m.id, clientRequestId, category, description: description.trim() || undefined, location });
      navigation.replace('RequestSent', { id: r.id, publicId: r.publicId });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ACTIVE_REQUEST_EXISTS') {
        const rid = (e.details as { requestId?: string })?.requestId;
        Alert.alert('Active request', e.message, [{ text: 'Close', style: 'cancel' }, ...(rid ? [{ text: 'Open it', onPress: () => navigation.navigate('RequestDetail', { id: rid }) }] : [])]);
      } else Alert.alert('Request not sent', errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <ProviderCard provider={{ ...m, distanceKm: dist ?? undefined }} footer={<ContactActions phone={m.phone} location={m.location} label={m.name} />} />
      <Card>
        {m.specialization ? <KeyValue label="Specialization" value={m.specialization} /> : null}
        {m.skills.length ? <KeyValue label="Skills" value={m.skills.map((s) => labelOf(BREAKDOWN_CATEGORIES, s)).join(', ')} /> : null}
        {m.experienceYears != null ? <KeyValue label="Experience" value={`${m.experienceYears} years (as provided)`} /> : null}
        {m.serviceArea ? <KeyValue label="Service area" value={m.serviceArea} /> : null}
        {m.openingHours ? <KeyValue label="Opening hours" value={m.openingHours} /> : null}
        {m.website ? <KeyValue label="Website" value={m.website} /> : null}
        <KeyValue label="Phone" value={m.phone ?? 'Not listed'} />
        <KeyValue label="Distance" value={dist != null ? formatKm(dist) : null} />
        <KeyValue label="Address" value={m.address} />
      </Card>

      <SectionHeader title={`Reviews (${m.reviews?.length ?? 0})`} />
      {m.reviews?.length ? m.reviews.map((r, i) => (
        <Card key={i}>
          <Text style={{ color: colors.secondary, fontSize: 18 }}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</Text>
          {r.comment ? <Text style={{ color: colors.text, marginTop: 4 }}>{r.comment}</Text> : null}
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{formatDateTime(r.at)}</Text>
        </Card>
      )) : <Text style={{ color: colors.textMuted }}>No reviews yet.</Text>}

      <SectionHeader title="Request assistance" />
      {serverConfig?.requestsEnabled === false ? (
        <Notice tone="info" text="Requests to mechanics cannot be sent yet because the request service is not connected. Please call the mechanic or open directions." />
      ) : m.id.startsWith('sm-') ? (
        // SaarthiMitra's own list: help is asked for with Emergency SOS, which reaches the registered mechanics nearby.
        <>
          <Notice tone="info" text={m.id.startsWith('sm-mech-')
            ? 'This mechanic is registered on SaarthiMitra. Use Emergency SOS: it reaches this mechanic and the other registered mechanics near you, and the first one free accepts.'
            : 'This garage is not on the SaarthiMitra app yet. Call them, or use Emergency SOS to reach the registered mechanics near you.'} />
          <Button title="Emergency SOS" icon="alarm-light" variant="danger" onPress={() => navigation.navigate('Sos')} />
        </>
      ) : m.isAvailable === false ? <Notice tone="danger" text="This mechanic is marked unavailable right now. Choose another mechanic or use Emergency SOS." /> : !requesting ? (
        <Button title="Request this mechanic" icon="wrench" onPress={() => setRequesting(true)} />
      ) : (
        <Card>
          <ChipSelect label="What is the problem?" required options={BREAKDOWN_CATEGORIES} value={category} onChange={setCategory} />
          <Input label="Details (optional)" value={description} onChangeText={setDescription} multiline maxLength={1000} />
          <Notice tone="info" text="Your current location will be shared with this mechanic only, for this request. The mechanic must accept before coming." />
          <Button title="Confirm & send request" icon="send" onPress={submit} loading={sending} />
          <Button title="Cancel" variant="ghost" onPress={() => setRequesting(false)} style={{ marginTop: spacing.sm }} />
        </Card>
      )}
    </Screen>
  );
}
