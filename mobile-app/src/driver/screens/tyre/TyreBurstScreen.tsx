import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, font, radius, spacing } from '../../constants/theme';
import { Button, ChipSelect, Icon, Input, Notice, Screen, SectionHeader, Stepper, Card, OptionGrid } from '../../components/ui';
import { ImageAttachments } from '../../components/ImageAttachments';
import { LocationSection } from '../../components/LocationSection';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/endpoints';
import { COMMON_TYRE_SIZES, TUBE_TYPES, TYRE_POSITIONS, TYRE_TYPES } from '../../constants/options';
import { getJson, setJson, remove, KEYS } from '../../services/storage';
import { sendSmsFallback, submitEmergency } from '../../services/emergency';
import { FIX_MAX_AGE_MS, whyNotSent } from '../../services/emergencyRules';
import type { PickedImage } from '../../services/upload';
import { formatKm, uid } from '../../utils/format';
import type { LocationPayload, Provider, Truck } from '../../types';
import type { MainScreen } from '../../navigation/types';

interface Draft {
  clientRequestId: string;
  truckId: string | null;
  tyreSize: string;
  brandPreference: string;
  tyreType: string;
  tubeType: string;
  damagedCount: number;
  quantityRequired: number;
  positions: string[];
  otherSpecs: string;
  description: string;
  needsFitting: boolean | null;
  images: PickedImage[];
  shop: { id: string; name: string; phone: string | null; address: string | null } | null;
}

const emptyDraft = (): Draft => ({
  clientRequestId: uid(), truckId: null, tyreSize: '', brandPreference: '', tyreType: '', tubeType: '', damagedCount: 1, quantityRequired: 1,
  positions: [], otherSpecs: '', description: '', needsFitting: null, images: [], shop: null,
});


// Who receives the request: tyre shops are not connected yet, so it goes to registered mechanics who do tyre work.
const TYRE_ROUTE = 'Your request goes to registered SaarthiMitra mechanics near you who do tyre work. Tyre shops do not receive it: call a shop yourself if you only need to buy a tyre.';
export function TyreBurstScreen({ navigation }: MainScreen<'TyreBurst'>) {
  const { t, location: appLocation, locationUpdatedAt, isOnline, serverConfig, refreshLocation } = useApp();
  const { profile } = useAuth();
  const [d, setD] = useState<Draft>(emptyDraft);
  // The driver's chosen location; until they choose, use this session's GPS reading (never a stale cache).
  const [pickedLocation, setLocation] = useState<LocationPayload | null>(null);
  const location = pickedLocation ?? (appLocation && locationUpdatedAt ? appLocation : null);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [shops, setShops] = useState<Provider[] | null>(null);
  const [shopsError, setShopsError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [sending, setSending] = useState(false);
  const loaded = useRef(false);
  // One confirmation and one send at a time: taps arriving while the dialog or the send is active are ignored (QA BUG-4).
  const busy = useRef(false);
  const release = () => { busy.current = false; };
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  const applyTruck = (tr: Truck | undefined, base: Draft): Draft => (tr ? {
    ...base, truckId: tr.id,
    tyreSize: base.tyreSize || tr.tyre?.tyreSize || '', tyreType: base.tyreType || tr.tyre?.tyreType || '', tubeType: base.tubeType || tr.tyre?.tubeType || '',
  } : base);

  useEffect(() => {
    (async () => {
      const saved = await getJson<Draft | null>(KEYS.tyreDraft, null);
      const tr = await api.trucks().catch(async () => getJson<Truck[]>(KEYS.trucksCache, []));
      setTrucks(tr);
      const base = saved || emptyDraft();
      setD(base.truckId ? base : applyTruck(tr.find((x) => x.isPrimary) || tr[0], base));
      loaded.current = true;
    })();
  }, []);
  // A fresh GPS fix as soon as the screen opens (an old reading must not decide where help is sent).
  useEffect(() => {
    refreshLocation(true, { maxAgeMs: FIX_MAX_AGE_MS }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);
  useEffect(() => {
    if (loaded.current) setJson(KEYS.tyreDraft, d);
  }, [d]);

  // Nearby shop discovery (stock is confirmed by shops only after the request is sent).
  useEffect(() => {
    if (!location || !isOnline) return;
    const timer = setTimeout(() => {
      setShopsError(null);
      api.nearbyTyreShops({ lat: location.lat, lng: location.lng, tyreSize: d.tyreSize || undefined })
        .then((r) => setShops(r.items))
        .catch(() => setShopsError('Could not load nearby shops.'));
    }, 600); // debounce while typing the tyre size
    return () => clearTimeout(timer);
  }, [location, isOnline, d.tyreSize]);

  const send = async () => {
    try {
      await sendOnce();
    } finally {
      release();
    }
  };

  const sendOnce = async () => {
    const e: Record<string, string | undefined> = {};
    if (d.tyreSize.trim().length < 3) e.tyreSize = 'Enter the tyre size (written on the tyre side)';
    if (d.needsFitting === null) e.fitting = 'Choose if you need fitting help';
    if (!location) e.location = 'Location is needed to find shops';
    if (d.quantityRequired < 1) e.qty = 'At least 1 tyre';
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      Alert.alert('Missing information', Object.values(e).filter(Boolean).join('\n'));
      return;
    }
    setSending(true);
    // Read GPS again right now, unless the driver typed the place themselves.
    let loc = location!;
    if (loc.source !== 'MANUAL') {
      const f = await refreshLocation(true, { maxAgeMs: FIX_MAX_AGE_MS, timeoutMs: 10000 }).catch(() => null);
      if (f) { loc = f; setLocation(f); }
    }
    const truck = trucks.find((x) => x.id === d.truckId);
    const out = await submitEmergency('TYRE', {
      clientRequestId: d.clientRequestId, truckId: d.truckId, tyreSize: d.tyreSize.trim(), brandPreference: d.brandPreference.trim() || null,
      tyreType: d.tyreType || null, tubeType: d.tubeType || null, quantityRequired: d.quantityRequired, damagedCount: d.damagedCount,
      positions: d.positions, otherSpecs: d.otherSpecs.trim() || null, needsFitting: !!d.needsFitting, description: d.description.trim() || null, preferredShop: d.shop ?? null,
      location: loc,
    }, d.images, truck?.registrationNumber ?? null);
    setSending(false);
    if (out.request) {
      await remove(KEYS.tyreDraft);
      if (out.photoUploadFailed) Alert.alert('Request sent', `${out.photoUploadFailed} photo(s) could not be uploaded.`);
      navigation.replace('RequestSent', { id: out.request.id, publicId: out.request.publicId });
      return;
    }
    if (out.pending) {
      await remove(KEYS.tyreDraft);
      const why = whyNotSent(out.error);
      const noService = why === 'noService';
      const [title, text] = {
        noService: ['Tyre request saved – NOT sent', 'The request service is not connected yet, so no tyre shop has received your request. It is saved on this phone. Call a nearby tyre shop directly from the Tyre shops list.'],
        offline: ['NOT SENT – no internet', 'Your tyre request is saved on this phone and will be sent when the network returns. You can also send an SMS now.'],
        server: ['NOT SENT – server problem', 'Your tyre request is saved on this phone and the app keeps trying to send it. You can also send an SMS now.'],
        login: ['NOT SENT – please log in again', 'Your login has expired. Your tyre request is saved on this phone and will be sent after you log in. You can also send an SMS now.'],
      }[why];
      Alert.alert(title, text, why === 'login' ? [{ text: 'Send by SMS', onPress: () => { sendSmsFallback(out.pending!, profile); } }, { text: 'OK' }] : [
          { text: 'Send by SMS', onPress: async () => { await sendSmsFallback(out.pending!, profile); navigation.goBack(); } },
          ...(noService ? [{ text: 'Tyre shops', onPress: () => navigation.replace('TyreShops') }] : []),
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      return;
    }
    const err = out.error;
    if (err?.code === 'ACTIVE_REQUEST_EXISTS') {
      const id = (err.details as { requestId?: string })?.requestId;
      Alert.alert('Active tyre request', err.message, [{ text: 'Close', style: 'cancel' }, ...(id ? [{ text: 'Open it', onPress: () => navigation.replace('RequestDetail', { id }) }] : [])]);
    } else Alert.alert('Could not send', err?.message || 'Please try again.');
  };

  /** Asks for confirmation before anything is submitted (missing details are reported by send()). */
  const submit = () => {
    if (busy.current) return;
    busy.current = true;
    if (d.tyreSize.trim().length < 3 || d.needsFitting === null || !location) return send();
    Alert.alert('Send tyre request?', `${d.tyreSize.trim()} · ${d.quantityRequired}\n${d.needsFitting ? 'With fitting help' : 'Tyre only'}\n\n${TYRE_ROUTE}`, [
      { text: 'Cancel', style: 'cancel', onPress: release },
      { text: 'Send request', onPress: send },
    ], { cancelable: true, onDismiss: release });
  };

  const renderFitOption = (value: boolean, label: string) => {
    const on = d.needsFitting === value;
    return (
      <Pressable key={String(value)} onPress={() => { set('needsFitting')(value); setErrors((x) => ({ ...x, fitting: undefined })); }} accessibilityRole="radio" accessibilityState={{ checked: on }}
        style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderRadius: radius.md, borderWidth: 2, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primaryLight : colors.surface, marginBottom: spacing.sm, minHeight: 56 }}>
        <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} size={24} color={on ? colors.primary : colors.textMuted} />
        <Text style={{ marginLeft: spacing.sm, fontSize: 16, fontWeight: '600', color: colors.text, flex: 1 }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <Screen contentStyle={{ paddingBottom: spacing.xl }} edges={['left', 'right', 'bottom']} footer={<Button title={t('findTyreShops')} icon="tire" variant="accent" onPress={submit} loading={sending} />}>
      <Notice tone="warning" icon="alert-circle" title={t('tyreTitle')} text={t('sosSafety')} />
      {!isOnline ? <Notice tone="warning" text="No internet. The request will be saved on this phone until it can be sent." /> : null}

      {trucks.length > 1 ? (
        <ChipSelect label="Which truck?" options={trucks.map((x) => ({ value: x.id, label: x.registrationNumber }))} value={d.truckId}
          onChange={(v: string) => setD((p) => applyTruck(trucks.find((x) => x.id === v), { ...p, tyreSize: '', tyreType: '', tubeType: '' }))} />
      ) : trucks.length === 1 ? <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>Truck: {trucks[0].registrationNumber}</Text> : null}

      <SectionHeader title="Tyre specifications" />
      <Input label={t('tyreSize')} required value={d.tyreSize} onChangeText={set('tyreSize')} placeholder="e.g. 295/80R22.5" error={errors.tyreSize} autoCapitalize="characters" />
      <OptionGrid label="Common sizes" columns={2} options={COMMON_TYRE_SIZES.map((s) => ({ value: s, label: s }))} value={d.tyreSize} onChange={set('tyreSize')} />
      <OptionGrid label="Tyre type" columns={3} options={TYRE_TYPES} value={d.tyreType} onChange={set('tyreType')} />
      <OptionGrid label="Tubeless or tube type" columns={2} options={TUBE_TYPES} value={d.tubeType} onChange={set('tubeType')} />
      <Input label="Brand preference (optional)" value={d.brandPreference} onChangeText={set('brandPreference')} placeholder="MRF, Apollo, JK, CEAT…" />
      {/* Two independent counters: every tap changes the value by exactly 1 (minimum 1). */}
      <Card style={{ paddingVertical: spacing.sm, marginBottom: spacing.lg }}>
        <Stepper label={t('damagedTyres')} value={d.damagedCount} onChange={set('damagedCount')} min={1} max={20} />
        <View style={{ height: 1, backgroundColor: colors.border }} />
        <Stepper label={t('tyresRequired')} value={d.quantityRequired} onChange={set('quantityRequired')} min={1} max={20} />
      </Card>
      <OptionGrid label={t('tyrePosition')} columns={2} multi options={TYRE_POSITIONS} value={d.positions} onChange={set('positions')} />
      <Input label="Other specifications (optional)" value={d.otherSpecs} onChangeText={set('otherSpecs')} placeholder="Ply rating, load index…" />

      <SectionHeader title={t('needFitting')} />
      <Notice tone="info" text={TYRE_ROUTE} />
      {renderFitOption(true, t('yesFitting'))}
      {renderFitOption(false, t('noFitting'))}
      {errors.fitting ? <Text style={{ color: colors.danger, marginBottom: spacing.md }}>{errors.fitting}</Text> : null}

      <LocationSection emergency value={location} onChange={setLocation} />

      <SectionHeader title={`Tyre shops within ${serverConfig?.serviceRadiusKm ?? 10} km`} />
      {!location ? <Text style={{ color: colors.textMuted }}>Share your location to see nearby shops.</Text>
        : !isOnline && shops === null ? <Text style={{ color: colors.textMuted }}>Nearby shops need internet. You can still fill in and save the request.</Text>
        : shopsError ? <Text style={{ color: colors.danger }}>{shopsError}</Text>
          : shops === null ? <Text style={{ color: colors.textMuted }}>{t('loading')}</Text>
            : shops.length === 0 ? <Notice tone="warning" text="No tyre shops are listed near you. You can still save the request, or open Tyre shops and search a larger distance." />
              : (
                <View style={{ marginBottom: spacing.md }}>
                  <Notice tone="info" text="Optional: choose the shop you prefer. Nothing is sent to the shop – stock and prices are not available, so please call to confirm." />
                  {shops.slice(0, 8).map((s) => {
                    const on = d.shop?.id === s.id;
                    return (
                      <Pressable key={s.id} onPress={() => set('shop')(on ? null : { id: s.id, name: s.name, phone: s.phone, address: s.address })} accessibilityRole="radio" accessibilityState={{ checked: on }}
                        style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderRadius: radius.md, borderWidth: 2, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primaryLight : colors.surface, marginBottom: spacing.sm }}>
                        <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} size={22} color={on ? colors.primary : colors.textMuted} />
                        <View style={{ flex: 1, marginLeft: spacing.sm }}>
                          <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={2}>{s.name}</Text>
                          <Text style={{ color: colors.textMuted, fontSize: font.small }}>{formatKm(s.distanceKm)}{s.phone ? ` · ${s.phone}` : ''}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  <Button small title="See all tyre shops" icon="map-search-outline" variant="ghost" onPress={() => navigation.navigate('TyreShops')} />
                </View>
              )}

      <ImageAttachments label={t('addPhotos')} images={d.images} onChange={set('images')} />
      <Input label={t('description')} value={d.description} onChangeText={set('description')} multiline maxLength={1000} style={{ minHeight: 80, textAlignVertical: 'top' }} />
    </Screen>
  );
}
