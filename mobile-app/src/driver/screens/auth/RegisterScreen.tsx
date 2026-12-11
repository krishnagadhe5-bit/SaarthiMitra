import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Text, Alert } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';
import { colors, spacing } from '../../constants/theme';
import { Button, Input, Notice, OfflineBanner } from '../../components/ui';
import { LanguageSelector } from '../../components/LanguageSelector';
import { Logo } from '../../components/cards';
import { COUNTRY_CODE, PhoneField, validateIndianMobile } from '../../components/PhoneField';
import { SearchableSelect } from '../../components/SearchableSelect';
import { startRegistration } from '../../auth/emailCode';
import { ApiError, errorMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { useFormScroll } from '../../hooks/useFormScroll';
import { INDIAN_STATES } from '../../constants/options';
import { citiesOf } from '../../constants/indiaCities';
import { isValidEmail } from '../../utils/format';
import { LOCAL_MODE } from '../../local/config';
import type { AuthScreen } from '../../navigation/types';

type Errors = Partial<Record<'fullName' | 'phone' | 'email' | 'address' | 'state' | 'city', string | null>>;

export function RegisterScreen({ navigation }: AuthScreen<'Register'>) {
  const { t, lang } = useApp();
  const headerHeight = useHeaderHeight();
  const { scrollRef, field } = useFormScroll();
  const [f, setF] = useState({ fullName: '', phone: '', email: '', address: '', state: '', city: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => { setF((p) => ({ ...p, [k]: v })); if (errors[k as keyof Errors]) setErrors((e) => ({ ...e, [k]: null })); };

  const stateValid = INDIAN_STATES.includes(f.state.trim());

  // Changing the state clears a city that no longer belongs to it.
  const setState = (v: string) => {
    setF((p) => {
      const cities = citiesOf(v.trim());
      const keep = !p.city || cities.length === 0 || cities.some((c) => c.toLowerCase() === p.city.trim().toLowerCase());
      return { ...p, state: v, city: keep ? p.city : '' };
    });
    if (errors.state) setErrors((e) => ({ ...e, state: null }));
  };

  const validate = (): boolean => {
    const e: Errors = {};
    if (f.fullName.trim().length < 2) e.fullName = 'Enter your full name';
    e.phone = validateIndianMobile(f.phone);
    if (!isValidEmail(f.email.trim())) e.email = 'Enter a valid email address';
    if (f.address.trim().length < 3) e.address = 'Enter your address';
    if (!f.state.trim()) e.state = 'Choose your state';
    else if (!stateValid) e.state = 'Choose a state from the list';
    if (f.city.trim().length < 2) e.city = 'Choose or type your city';
    setErrors(e);
    return !Object.values(e).some(Boolean);
  };

  const submit = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      const email = f.email.trim().toLowerCase();
      const r = await startRegistration({ ...f, countryCode: COUNTRY_CODE, preferredLanguage: lang, fullName: f.fullName.trim(), email, address: f.address.trim(), state: f.state.trim(), city: f.city.trim() });
      navigation.navigate('Otp', { email, purpose: 'REGISTER', devOtp: r.devOtp, resendAfter: r.resendAfterSeconds, demo: r.channel === 'demo', supabase: r.channel === 'supabase' });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ALREADY_REGISTERED') {
        Alert.alert('Already registered', e.message, [{ text: 'Log in', onPress: () => navigation.navigate('Login') }]);
      } else if (e instanceof ApiError && e.code === 'OTP_COOLDOWN') {
        Alert.alert('Please wait', e.message);
      } else Alert.alert('Registration failed', errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const cities = citiesOf(f.state.trim());

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['left', 'right', 'bottom']}>
      <OfflineBanner />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={{ alignItems: 'center', marginBottom: spacing.md }}><Logo size={44} /></View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
            <Text style={{ color: colors.textMuted, fontSize: 15, flex: 1, marginRight: spacing.md }}>
              Create your driver account. You can add your licence and truck details after verifying your email.
            </Text>
            <LanguageSelector />
          </View>

          <View {...field('fullName').wrapper}>
            <Input label="Full name" required value={f.fullName} onChangeText={set('fullName')} error={errors.fullName} autoCapitalize="words" autoComplete="name" onFocus={field('fullName').onFocus} />
          </View>
          <View {...field('phone').wrapper}>
            <PhoneField label={t('mobileNumber')} required value={f.phone} onChange={set('phone')} error={errors.phone} />
          </View>
          <View {...field('email').wrapper}>
            <Input label="Email Address" required placeholder="Enter your email address" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" error={errors.email} onFocus={field('email').onFocus} />
          </View>
          <View {...field('address').wrapper}>
            <Input label="Address" required value={f.address} onChangeText={set('address')} error={errors.address} multiline onFocus={field('address').onFocus} />
          </View>
          <View {...field('state').wrapper}>
            <SearchableSelect label="State" required value={f.state} onChange={setState} options={INDIAN_STATES} error={errors.state} placeholder="Search state or union territory" onFocus={field('state').onFocus} />
          </View>
          <View {...field('city').wrapper}>
            <SearchableSelect label="City" required value={f.city} onChange={set('city')} options={cities} allowCustom error={errors.city}
              placeholder={stateValid ? 'Search city or type your town' : 'Choose a state first'} disabled={!stateValid} disabledHint="Choose your state first" onFocus={field('city').onFocus} />
          </View>

          {LOCAL_MODE ? <Notice tone="warning" text="Email is not connected in local mode. A dummy code will be used, so this is not real verification." /> : null}
          <Button title="Register & send code" icon="arrow-right" onPress={submit} loading={loading} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
