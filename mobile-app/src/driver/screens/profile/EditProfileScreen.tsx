import React, { useState } from 'react';
import { View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { AuthImage, Button, Icon, Input, Notice, Screen } from '../../components/ui';
import { LanguageSelector } from '../../components/LanguageSelector';
import { SearchableSelect } from '../../components/SearchableSelect';
import { PhoneField, cleanIndianMobile } from '../../components/PhoneField';
import { useFormScroll } from '../../hooks/useFormScroll';
import { INDIAN_STATES } from '../../constants/options';
import { citiesOf } from '../../constants/indiaCities';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { runOrQueue } from '../../services/offlineQueue';
import { appendImage, pickFromGallery, takePhoto } from '../../services/upload';
import { isValidEmail } from '../../utils/format';
import type { DriverProfile, Lang } from '../../types';
import type { MainScreen } from '../../navigation/types';

export function EditProfileScreen({ navigation }: MainScreen<'EditProfile'>) {
  const { profile, setProfile } = useAuth();
  const { setLang } = useApp();
  const [f, setF] = useState({
    fullName: profile?.fullName ?? '', email: profile?.email ?? '', address: profile?.address ?? '', city: profile?.city ?? '',
    state: profile?.state ?? '', emergencyContact: cleanIndianMobile((profile?.emergencyContact ?? '').replace(/^\+/, '')), preferredLanguage: (profile?.preferredLanguage ?? 'en') as Lang,
  });
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const { scrollRef, field } = useFormScroll();
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const setState = (v: string) => setF((p) => {
    const cities = citiesOf(v.trim());
    const keep = !p.city || cities.length === 0 || cities.some((c) => c.toLowerCase() === p.city.trim().toLowerCase());
    return { ...p, state: v, city: keep ? p.city : '' };
  });
  if (!profile) return null;

  const save = async () => {
    const e: Record<string, string | null> = {};
    if (f.fullName.trim().length < 2) e.fullName = 'Enter your full name';
    if (f.email && !isValidEmail(f.email.trim())) e.email = 'Invalid email';
    const ec = f.emergencyContact ? `+91${f.emergencyContact}` : '';
    if (f.emergencyContact && !/^[6-9]\d{9}$/.test(f.emergencyContact)) e.emergencyContact = 'Enter a valid 10-digit mobile number';
    if (f.emergencyContact && f.emergencyContact === profile.phone) e.emergencyContact = 'Use a different number from your own';
    if (f.state.trim() && !INDIAN_STATES.includes(f.state.trim())) e.state = 'Choose a state from the list';
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setSaving(true);
    try {
      const body = { ...f, fullName: f.fullName.trim(), email: f.email.trim(), emergencyContact: ec };
      const r = await runOrQueue<DriverProfile>('Update profile', 'PUT', '/drivers/me', body);
      setLang(f.preferredLanguage);
      if (r.queued) {
        // Offline: use the edit on this phone right away (the emergency contact is needed for SOS SMS), and sync later.
        setProfile({
          ...profile, fullName: body.fullName, email: body.email || null, address: body.address || null, city: body.city || null,
          state: body.state || null, emergencyContact: ec || null, preferredLanguage: body.preferredLanguage,
        });
        Alert.alert('Saved on phone', 'No internet. Your changes will be sent automatically when you are online.');
      }
      else if (r.result) setProfile(r.result);
      navigation.goBack();
    } catch (err) {
      Alert.alert('Could not save', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const changePhoto = async (camera: boolean) => {
    const img = camera ? await takePhoto() : (await pickFromGallery())[0];
    if (!img) return;
    setUploading(true);
    try {
      const form = new FormData();
      appendImage(form, 'file', img);
      setProfile(await api.uploadPhoto(form));
    } catch (err) {
      Alert.alert('Upload failed', isNetworkError(err) ? 'No internet. Please try again when online.' : errorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Screen scrollRef={scrollRef} contentStyle={{ paddingBottom: 160 }} edges={['left', 'right', 'bottom']} footer={<Button title="Save" icon="check-circle" onPress={save} loading={saving} />}>
      <View style={{ alignItems: 'center', marginBottom: spacing.lg }}>
        {profile.photoUrl ? <AuthImage path={profile.photoUrl} style={{ width: 96, height: 96, borderRadius: 48 }} /> : (
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: colors.neutralSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="account" size={52} color={colors.textMuted} />
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
          <Button small title="Camera" icon="camera" variant="secondary" loading={uploading} onPress={() => changePhoto(true)} />
          <Button small title="Gallery" icon="image" variant="secondary" disabled={uploading} onPress={() => changePhoto(false)} />
        </View>
      </View>
      <Input label="Full name" required value={f.fullName} onChangeText={set('fullName')} error={errors.fullName} />
      <Input label="Mobile number" value={`${profile.countryCode} ${profile.phone}`} editable={false} hint="Mobile number cannot be changed here." />
      <Input label="Email (optional)" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" error={errors.email} />
      <View {...field('emergency').wrapper}>
        <PhoneField label="Emergency contact number" value={f.emergencyContact} onChange={set('emergencyContact')} error={errors.emergencyContact} />
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: -spacing.sm, marginBottom: spacing.lg }}>Family member or fleet owner. Used for SMS SOS when there is no internet.</Text>
      </View>
      <View {...field('address').wrapper}><Input label="Address" value={f.address} onChangeText={set('address')} multiline onFocus={field('address').onFocus} /></View>
      <View {...field('state').wrapper}>
        <SearchableSelect label="State" value={f.state} onChange={setState} options={INDIAN_STATES} error={errors.state} placeholder="Search state or union territory" onFocus={field('state').onFocus} />
      </View>
      <View {...field('city').wrapper}>
        <SearchableSelect label="City" value={f.city} onChange={set('city')} options={citiesOf(f.state.trim())} allowCustom placeholder="Search city or type your town" onFocus={field('city').onFocus} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>Preferred language</Text>
        <LanguageSelector />
      </View>
      <Notice tone="info" text="Your profile is private. It is never shown to other drivers." />
    </Screen>
  );
}
