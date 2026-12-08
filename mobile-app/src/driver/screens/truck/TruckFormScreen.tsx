import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { AuthImage, Badge, Button, Card, ChipSelect, Input, Loader, Notice, Screen, SectionHeader, Stepper, Toggle } from '../../components/ui';
import { api, type TruckInput } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { appendImage, pickFromGallery, takePhoto } from '../../services/upload';
import { COMMON_TYRE_SIZES, FUEL_TYPES, TRUCK_TYPES, TUBE_TYPES, TYRE_TYPES } from '../../constants/options';
import { isValidRegNo, KYC_LABEL, toneOf } from '../../utils/format';
import { checkDimensions, DIMENSION_LIMITS } from '../../utils/truckProfile';
import { parseNumber } from '../../utils/fuel';
import type { Truck, TruckDimensions } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function TruckFormScreen({ route, navigation }: MainScreen<'TruckForm'>) {
  const id = route.params?.id;
  const fromSetup = route.params?.fromSetup;
  const { refreshProfile } = useAuth();
  const [truck, setTruck] = useState<Truck | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  // Taps can arrive before `saving` re-renders; the ref ignores them at once (QA BUG-3: duplicate create requests).
  const savingRef = useRef(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [f, setF] = useState({
    registrationNumber: '', manufacturer: '', model: '', truckType: '', axles: 2, fuelType: 'DIESEL', isPrimary: false,
    tyreSize: '', tyreType: '', tubeType: '', tyreCount: 6, specifications: '', spareAvailable: false,
    heightM: '', widthM: '', lengthM: '', grossWeightT: '', weightPerAxleT: '', trailerCount: 0,
  });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    navigation.setOptions({ title: id ? 'Edit truck' : 'Add truck' });
    if (!id) return;
    api.truck(id).then((t) => {
      setTruck(t);
      setF({
        registrationNumber: t.registrationNumber, manufacturer: t.manufacturer ?? '', model: t.model ?? '', truckType: t.truckType ?? '',
        axles: t.axles ?? 2, fuelType: t.fuelType ?? 'DIESEL', isPrimary: t.isPrimary,
        tyreSize: t.tyre?.tyreSize ?? '', tyreType: t.tyre?.tyreType ?? '', tubeType: t.tyre?.tubeType ?? '', tyreCount: t.tyre?.tyreCount ?? 6,
        specifications: t.tyre?.specifications ?? '', spareAvailable: t.tyre?.spareAvailable ?? false,
        heightM: t.dimensions?.heightM != null ? String(t.dimensions.heightM) : '', widthM: t.dimensions?.widthM != null ? String(t.dimensions.widthM) : '',
        lengthM: t.dimensions?.lengthM != null ? String(t.dimensions.lengthM) : '', grossWeightT: t.dimensions?.grossWeightT != null ? String(t.dimensions.grossWeightT) : '',
        weightPerAxleT: t.dimensions?.weightPerAxleT != null ? String(t.dimensions.weightPerAxleT) : '', trailerCount: t.dimensions?.trailerCount ?? 0,
      });
    }).catch((e) => Alert.alert('Could not load truck', errorMessage(e))).finally(() => setLoading(false));
  }, [id, navigation]);

  const save = async () => {
    if (savingRef.current) return;
    const e: Record<string, string | null> = {};
    if (!isValidRegNo(f.registrationNumber)) e.registrationNumber = 'Enter a valid registration number, e.g. MH12AB1234';
    if (f.tyreSize && f.tyreSize.trim().length < 3) e.tyreSize = 'Enter a valid tyre size';
    // Size and weight: optional as a whole, but if started it must be complete and sensible (truck routing depends on it).
    const sizeTexts = [f.heightM, f.widthM, f.lengthM, f.grossWeightT, f.weightPerAxleT].map((x) => x.trim());
    let dimensions: TruckDimensions | null = null;
    if (sizeTexts.some(Boolean)) {
      dimensions = {
        heightM: parseNumber(f.heightM), widthM: parseNumber(f.widthM), lengthM: parseNumber(f.lengthM), grossWeightT: parseNumber(f.grossWeightT),
        weightPerAxleT: f.weightPerAxleT.trim() ? parseNumber(f.weightPerAxleT) : null, trailerCount: f.trailerCount,
      };
      const problem = checkDimensions(dimensions);
      if (problem) e.dimensions = problem;
    }
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    const body: TruckInput = {
      registrationNumber: f.registrationNumber, manufacturer: f.manufacturer.trim() || null, model: f.model.trim() || null,
      truckType: f.truckType || null, axles: f.axles, fuelType: f.fuelType || null, isPrimary: f.isPrimary,
      dimensions,
      tyre: f.tyreSize.trim() ? {
        tyreSize: f.tyreSize.trim(), tyreType: f.tyreType || null, tubeType: f.tubeType || null, tyreCount: f.tyreCount,
        specifications: f.specifications.trim() || null, spareAvailable: f.spareAvailable,
      } : null,
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = id ? await api.updateTruck(id, body) : await api.createTruck(body);
      setTruck(saved);
      refreshProfile().catch(() => {});
      if (!id) {
        Alert.alert('Truck saved', 'Now add a truck photo and RC document for verification.');
        navigation.setParams({ id: saved.id });
      } else navigation.goBack();
    } catch (err) {
      Alert.alert('Could not save truck', errorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const upload = async (docType: 'TRUCK_PHOTO' | 'RC', camera: boolean) => {
    if (!truck) return;
    const img = camera ? await takePhoto() : (await pickFromGallery())[0];
    if (!img) return;
    setUploading(docType);
    try {
      const form = new FormData();
      appendImage(form, 'file', img);
      form.append('docType', docType);
      setTruck(await api.uploadTruckDocument(truck.id, form));
    } catch (err) {
      Alert.alert('Upload failed', errorMessage(err));
    } finally {
      setUploading(null);
    }
  };

  if (loading) return <Loader />;

  return (
    <Screen edges={['left', 'right', 'bottom']} footer={<Button title={id ? 'Save changes' : 'Save truck'} icon="check-circle" onPress={save} loading={saving} />}>
      <SectionHeader title="Truck information" />
      <Input label="Registration number" required value={f.registrationNumber} onChangeText={(v) => set('registrationNumber')(v.toUpperCase())}
        autoCapitalize="characters" placeholder="MH12AB1234" error={errors.registrationNumber} />
      <Input label="Manufacturer" value={f.manufacturer} onChangeText={set('manufacturer')} placeholder="Tata, Ashok Leyland, BharatBenz…" />
      <Input label="Model" value={f.model} onChangeText={set('model')} placeholder="e.g. Signa 4825.TK" />
      <ChipSelect label="Truck type" options={TRUCK_TYPES} value={f.truckType} onChange={set('truckType')} />
      <Stepper label="Number of axles" value={f.axles} onChange={set('axles')} min={2} max={10} />
      <ChipSelect label="Fuel type" options={FUEL_TYPES} value={f.fuelType} onChange={set('fuelType')} />
      <Toggle label="Primary truck" description="Used by default for SOS and tyre requests" value={f.isPrimary} onChange={set('isPrimary')} />

      <SectionHeader title="Size and weight (for truck routing)" />
      <Notice tone="info" text="Truck routes avoid roads and bridges your truck cannot use. Enter your truck's real size and weight. If you leave this empty, no truck route can be calculated." />
      <Input label={DIMENSION_LIMITS.heightM.label} value={f.heightM} onChangeText={set('heightM')} placeholder="e.g. 3.8" keyboardType="decimal-pad" />
      <Input label={DIMENSION_LIMITS.widthM.label} value={f.widthM} onChangeText={set('widthM')} placeholder="e.g. 2.5" keyboardType="decimal-pad" />
      <Input label={DIMENSION_LIMITS.lengthM.label} value={f.lengthM} onChangeText={set('lengthM')} placeholder="e.g. 12" keyboardType="decimal-pad" />
      <Input label={DIMENSION_LIMITS.grossWeightT.label} value={f.grossWeightT} onChangeText={set('grossWeightT')} placeholder="e.g. 28" keyboardType="decimal-pad" />
      <Input label={`${DIMENSION_LIMITS.weightPerAxleT.label} – optional`} value={f.weightPerAxleT} onChangeText={set('weightPerAxleT')} placeholder="e.g. 10" keyboardType="decimal-pad" />
      <Stepper label="Number of trailers" value={f.trailerCount} onChange={set('trailerCount')} min={0} max={3} />
      {errors.dimensions ? <Text style={{ color: colors.danger, marginBottom: spacing.md }}>{errors.dimensions}</Text> : null}

      <SectionHeader title="Tyre information" />
      <Input label="Tyre size" value={f.tyreSize} onChangeText={set('tyreSize')} placeholder="e.g. 295/80R22.5" error={errors.tyreSize} />
      <ChipSelect options={COMMON_TYRE_SIZES.map((s) => ({ value: s, label: s }))} value={f.tyreSize} onChange={set('tyreSize')} />
      <ChipSelect label="Tyre type" options={TYRE_TYPES} value={f.tyreType} onChange={set('tyreType')} />
      <ChipSelect label="Tube" options={TUBE_TYPES} value={f.tubeType} onChange={set('tubeType')} />
      <Stepper label="Number of tyres" value={f.tyreCount} onChange={set('tyreCount')} min={4} max={30} />
      <Input label="Other tyre specifications" value={f.specifications} onChangeText={set('specifications')} placeholder="Load index, ply rating…" />
      <Toggle label="Spare tyre available" value={f.spareAvailable} onChange={set('spareAvailable')} />

      {truck ? (
        <>
          <SectionHeader title="Documents" />
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>Verification</Text>
              <Badge label={KYC_LABEL[truck.verificationStatus] || truck.verificationStatus} tone={toneOf(truck.verificationStatus)} />
            </View>
            <Text style={{ color: colors.textMuted, marginTop: 4 }}>Upload the Registration Certificate (RC). It is reviewed manually by the SaarthiMitra team.</Text>
            {truck.verificationRemarks ? <Text style={{ color: colors.text, marginTop: 6 }}>{truck.verificationRemarks}</Text> : null}
          </Card>
          {(['TRUCK_PHOTO', 'RC'] as const).map((d) => {
            const url = d === 'RC' ? truck.rcUrl : truck.photoUrl;
            return (
              <Card key={d}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{d === 'RC' ? 'Registration certificate (RC)' : 'Truck photo'}</Text>
                {url ? <AuthImage path={url} style={{ width: '100%', height: 160, borderRadius: 12, marginTop: spacing.sm }} /> : <Text style={{ color: colors.textMuted, marginTop: 4 }}>Not uploaded</Text>}
                <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
                  <Button small title="Camera" icon="camera" variant="secondary" loading={uploading === d} disabled={!!uploading} onPress={() => upload(d, true)} style={{ flex: 1 }} />
                  <Button small title="Gallery" icon="image" variant="secondary" disabled={!!uploading} onPress={() => upload(d, false)} style={{ flex: 1 }} />
                </View>
              </Card>
            );
          })}
          {fromSetup ? <Button title="Done – back to setup" variant="secondary" onPress={() => navigation.goBack()} /> : null}
        </>
      ) : (
        <Notice tone="info" text="Save the truck first, then you can upload the truck photo and RC document." />
      )}
    </Screen>
  );
}
