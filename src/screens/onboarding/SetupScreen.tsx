import React, { useCallback } from 'react';
import { View } from 'react-native';
import { Text } from '../../components/T';
import { useFocusEffect } from '@react-navigation/native';
import { colors, spacing } from '../../constants/theme';
import { Badge, Button, Card, H1, Icon, Notice, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { KYC_LABEL, toneOf } from '../../utils/format';
import type { MainScreen } from '../../navigation/types';
import type { IconName } from '../../constants/options';

function Step({ n, title, text, done, icon, onPress, badge }: { n: number; title: string; text: string; done: boolean; icon: IconName; onPress: () => void; badge?: React.ReactNode }) {
  return (
    <Card onPress={onPress} tone={done ? 'success' : 'warning'}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: done ? colors.successSoft : colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={done ? 'check' : icon} size={24} color={done ? colors.success : colors.warning} />
        </View>
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{n}. {title}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 2 }}>{text}</Text>
          {badge ? <View style={{ marginTop: 6 }}>{badge}</View> : null}
        </View>
        <Icon name="chevron-right" size={26} color={colors.textMuted} />
      </View>
    </Card>
  );
}

/** New-driver onboarding: Driver details → Licence → Truck → Verification status → Home. */
export function SetupScreen({ navigation }: MainScreen<'Setup'>) {
  const { profile, refreshProfile } = useAuth();
  useFocusEffect(useCallback(() => {
    refreshProfile().catch(() => {});
  }, [refreshProfile]));

  if (!profile) return null;
  const personalDone = !!profile.emergencyContact;
  const licenceDone = profile.kyc.status !== 'NOT_SUBMITTED';
  const truckDone = profile.truckCount > 0;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <H1>Welcome, {profile.fullName.split(' ')[0]}!</H1>
      <Text style={{ color: colors.textMuted, marginVertical: spacing.md, fontSize: 16 }}>
        Complete these steps so help can reach you faster. You can skip and finish later from Profile.
      </Text>
      <Step n={1} title="Driver details" text="Emergency contact and photo" done={personalDone} icon="account" onPress={() => navigation.navigate('EditProfile')} />
      <Step n={2} title="Driving licence" text="Licence details and photo" done={licenceDone} icon="card-account-details"
        onPress={() => navigation.navigate('Licence')} badge={<Badge label={KYC_LABEL[profile.kyc.status]} tone={toneOf(profile.kyc.status)} />} />
      <Step n={3} title="Truck details" text="Registration, tyres and documents" done={truckDone} icon="truck"
        onPress={() => (truckDone ? navigation.navigate('Trucks') : navigation.navigate('TruckForm', { fromSetup: true }))} />
      <Notice tone="info" text="Licence verification is done by the SaarthiMitra team. Your status will show here as Pending until it is reviewed. SOS works even before verification." />
      <Button title="Go to Home" icon="home" onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] })} />
    </Screen>
  );
}
