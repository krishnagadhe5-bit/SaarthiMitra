import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { View } from 'react-native';
import { Card, ChipSelect, Icon, Input, Notice, OptionGrid, Screen, SectionHeader, SosButton } from '../../components/ui';
import { ImageAttachments } from '../../components/ImageAttachments';
import { LocationSection } from '../../components/LocationSection';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/endpoints';
import { BREAKDOWN_CATEGORIES, labelOf } from '../../constants/options';
import { getJson, setJson, remove, KEYS } from '../../services/storage';
import { sendSmsFallback, submitEmergency } from '../../services/emergency';
import { FIX_MAX_AGE_MS, fixProblem, whyNotSent } from '../../services/emergencyRules';
import type { PickedImage } from '../../services/upload';
import { uid } from '../../utils/format';
import type { LocationPayload, Truck } from '../../types';
import type { MainScreen } from '../../navigation/types';

interface Draft {
  clientRequestId: string;
  category: string | null;
  description: string;
  images: PickedImage[];
  truckId: string | null;
}

export function SosScreen({ navigation }: MainScreen<'Sos'>) {
  const { t, location: appLocation, locationUpdatedAt, isOnline, refreshLocation, tx } = useApp();
  const { profile } = useAuth();
  const [draft, setDraft] = useState<Draft>({ clientRequestId: uid(), category: null, description: '', images: [], truckId: null });
  // The driver's chosen location; until they choose, use this session's GPS reading (never a stale cache).
  const [pickedLocation, setLocation] = useState<LocationPayload | null>(null);
  const location = pickedLocation ?? (appLocation && locationUpdatedAt ? appLocation : null);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [errors, setErrors] = useState<{ category?: string; location?: string }>({});
  const [sending, setSending] = useState(false);
  const loaded = useRef(false);
  // One confirmation and one send at a time: taps arriving while the dialog or the send is active are ignored (QA BUG-4).
  const busy = useRef(false);
  const release = () => { busy.current = false; };

  // Restore an unfinished draft (e.g. app closed mid-way) and pre-fill a fresh GPS fix.
  useEffect(() => {
    (async () => {
      const d = await getJson<Draft | null>(KEYS.sosDraft, null);
      if (d) setDraft(d);
      loaded.current = true;
      const tr = await api.trucks().catch(async () => getJson<Truck[]>(KEYS.trucksCache, []));
      setTrucks(tr);
      if (!d?.truckId) setDraft((p) => ({ ...p, truckId: p.truckId ?? (tr.find((x) => x.isPrimary) || tr[0])?.id ?? null }));
    })();
  }, []);
  // A fresh GPS fix as soon as the screen opens (an old reading must not decide where help is sent).
  useEffect(() => {
    refreshLocation(true, { maxAgeMs: FIX_MAX_AGE_MS }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);
  useEffect(() => {
    if (loaded.current) setJson(KEYS.sosDraft, draft);
  }, [draft]);

  const send = async () => {
    try {
      await sendOnce();
    } finally {
      release();
    }
  };

  const sendOnce = async () => {
    const e: typeof errors = {};
    if (!draft.category) e.category = 'Choose what the problem is';
    if (!location) e.location = 'Location is needed to send help';
    setErrors(e);
    if (e.category || e.location) {
      Alert.alert('Missing information', [e.category, e.location].filter(Boolean).join('\n'));
      return;
    }
    setSending(true);
    // Read GPS again right now, unless the driver typed the place themselves.
    let loc = location!;
    if (loc.source !== 'MANUAL') {
      const f = await refreshLocation(true, { maxAgeMs: FIX_MAX_AGE_MS, timeoutMs: 10000 }).catch(() => null);
      if (f) { loc = f; setLocation(f); }
    }
    const truck = trucks.find((x) => x.id === draft.truckId);
    const out = await submitEmergency('BREAKDOWN', {
      clientRequestId: draft.clientRequestId,
      truckId: draft.truckId,
      category: draft.category!,
      description: draft.description.trim() || null,
      location: loc,
    }, draft.images, truck?.registrationNumber ?? null);
    setSending(false);

    if (out.request) {
      await remove(KEYS.sosDraft);
      if (out.photoUploadFailed) Alert.alert('SOS sent', `Your SOS ${out.request.publicId} was received. ${out.photoUploadFailed} photo(s) could not be uploaded – you can continue without them.`);
      navigation.replace('RequestSent', { id: out.request.id, publicId: out.request.publicId });
      return;
    }
    if (out.pending) {
      await remove(KEYS.sosDraft);
      const why = whyNotSent(out.error);
      const noService = why === 'noService';
      const [title, text] = {
        noService: ['SOS saved – NOT sent', 'The request service is not connected yet, so your SOS has NOT been sent to any mechanic. It is saved on this phone. For danger to life call 112, or call a mechanic from Find Mechanic.'],
        offline: ['SOS NOT SENT – no internet', 'Your SOS is saved on this phone and will be sent automatically when the network returns. You can also send it by SMS now. For danger to life call 112.'],
        server: ['SOS NOT SENT – server problem', 'Your SOS is saved on this phone and the app keeps trying to send it. You can also send it by SMS now. For danger to life call 112.'],
        login: ['SOS NOT SENT – please log in again', 'Your login has expired. Your SOS is saved on this phone and will be sent after you log in. You can also send it by SMS now. For danger to life call 112.'],
      }[why];
      Alert.alert(
        title,
        text,
        why === 'login' ? [{ text: 'Send by SMS', onPress: () => { sendSmsFallback(out.pending!, profile); } }, { text: 'OK' }] : [
          { text: 'Send by SMS', onPress: async () => { await sendSmsFallback(out.pending!, profile); navigation.goBack(); } },
          ...(noService ? [{ text: 'Find Mechanic', onPress: () => navigation.replace('Mechanics') }] : []),
          { text: 'OK', onPress: () => navigation.goBack() },
        ],
      );
      return;
    }
    const err = out.error;
    if (err?.code === 'ACTIVE_REQUEST_EXISTS') {
      const id = (err.details as { requestId?: string })?.requestId;
      Alert.alert('You already have an active SOS', err.message, [
        { text: 'Close', style: 'cancel' },
        ...(id ? [{ text: 'Open it', onPress: () => navigation.replace('RequestDetail', { id }) }] : []),
      ]);
    } else Alert.alert('Could not send SOS', err?.message || 'Please try again.');
  };

  /** Asks for confirmation before anything is submitted (missing details are reported by send()). */
  const submit = () => {
    if (busy.current) return;
    busy.current = true;
    if (!draft.category || !location) return send();
    const warn = location.source === 'GPS' && fixProblem(locationUpdatedAt, location.accuracy) ? `\n\n${tx('The GPS reading may be old or inaccurate. The app will read GPS again when you send.')}` : '';
    Alert.alert('Send SOS request?', `${labelOf(BREAKDOWN_CATEGORIES, draft.category)}\n${location.address || `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`}${warn}`, [
      { text: 'Cancel', style: 'cancel', onPress: release },
      { text: 'Send SOS', style: 'destructive', onPress: send },
    ], { cancelable: true, onDismiss: release });
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} footer={<SosButton title={t('sendSos')} onPress={submit} loading={sending} />}>
      <Notice tone="danger" icon="alert-circle" title={t('sosTitle')} text={t('sosSafety')} />
      {!isOnline ? <Notice tone="warning" text="No internet. Your SOS will be saved on this phone and you can send it by SMS. It is NOT received by SaarthiMitra until it is sent." /> : null}

      <LocationSection emergency value={location} onChange={(l) => { setLocation(l); setErrors((x) => ({ ...x, location: undefined })); }} />
      {errors.location ? <Text style={{ color: colors.danger, marginTop: -spacing.sm, marginBottom: spacing.md }}>{errors.location}</Text> : null}

      <SectionHeader title={t('whatHappened')} />
      <OptionGrid columns={2} options={BREAKDOWN_CATEGORIES} value={draft.category} onChange={(v: string) => { setDraft((p) => ({ ...p, category: v })); setErrors((x) => ({ ...x, category: undefined })); }} error={errors.category} />
      {draft.category === 'ACCIDENT' ? (
        <Notice tone="danger" title="Accident" text="If anyone is hurt, call 112 first. SaarthiMitra will send a mechanic, not an ambulance." />
      ) : null}

      {trucks.length > 1 ? (
        <ChipSelect label="Which truck?" options={trucks.map((x) => ({ value: x.id, label: x.registrationNumber }))} value={draft.truckId} onChange={(v: string) => setDraft((p) => ({ ...p, truckId: v }))} />
      ) : trucks.length === 1 ? (
        <Card style={{ paddingVertical: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Icon name="truck" size={22} color={colors.primary} />
            <Text style={{ color: colors.textMuted, marginLeft: spacing.sm, fontSize: font.small }}>Truck</Text>
            <Text style={{ marginLeft: 'auto', fontWeight: '800', fontSize: font.body, color: colors.text, letterSpacing: 0.5 }}>{trucks[0].registrationNumber}</Text>
          </View>
        </Card>
      ) : null}

      <ImageAttachments label={t('addPhotos')} images={draft.images} onChange={(images) => setDraft((p) => ({ ...p, images }))} />
      <Input label={t('description')} value={draft.description} onChangeText={(v) => setDraft((p) => ({ ...p, description: v }))} multiline maxLength={1000}
        placeholder="e.g. Engine stopped suddenly, smoke from bonnet" style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: spacing.md }} />
    </Screen>
  );
}
