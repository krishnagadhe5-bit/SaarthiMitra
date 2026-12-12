import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/T';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, spacing } from '../../constants/theme';
import { Badge, Card, Icon, Loader, Notice, Screen, SectionHeader } from '../../components/ui';
import { DriverProfileCard, Logo } from '../../components/cards';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useConfirmLogout } from '../../hooks/useConfirmLogout';
import type { MainStackParams } from '../../navigation/types';
import type { IconName } from '../../constants/options';
import { KYC_LABEL, toneOf } from '../../utils/format';

type Nav = NativeStackNavigationProp<MainStackParams>;

function Row({ icon, label, onPress, right, danger }: { icon: IconName; label: string; onPress: () => void; right?: React.ReactNode; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8 }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={24} color={danger ? colors.danger : colors.text} />
      <Text style={{ flex: 1, marginLeft: spacing.md, fontSize: 16, fontWeight: '600', color: danger ? colors.danger : colors.text }}>{label}</Text>
      {right}
      {!danger ? <Icon name="chevron-right" size={24} color={colors.textMuted} /> : null}
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <SectionHeader title={title} />
      <Card style={{ paddingVertical: 4 }}>{children}</Card>
    </>
  );
}

export function ProfileScreen() {
  const navigation = useNavigation<Nav>();
  const { profile, refreshProfile, signOut, profileFromCache } = useAuth();
  const { t, queue } = useApp();
  const confirmLogout = useConfirmLogout();
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => {
    refreshProfile().catch(() => {});
  }, [refreshProfile]));

  if (!profile) return <Loader />;
  const pendingSync = queue.filter((q) => q.status === 'PENDING').length;
  const failedSync = queue.filter((q) => q.status === 'FAILED').length;

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refreshProfile().catch(() => {}); setRefreshing(false); }}>
      {profileFromCache ? <Notice tone="warning" text="Showing saved profile. Connect to the internet to see the latest." /> : null}
      <DriverProfileCard profile={profile} />
      {pendingSync || failedSync ? (
        <Notice tone={failedSync ? 'danger' : 'warning'} text={`${pendingSync} change(s) waiting to sync${failedSync ? `, ${failedSync} failed (open Settings to review)` : ''}.`} />
      ) : null}

      <Group title="Account">
        <Row icon="account" label="Personal information" onPress={() => navigation.navigate('EditProfile')} />
        <Row icon="card-account-details" label="Driving licence" onPress={() => navigation.navigate('Licence')}
          right={<Badge label={KYC_LABEL[profile.kyc.status]} tone={toneOf(profile.kyc.status)} />} />
        <Row icon="truck" label={`${t('myTrucks')} (${profile.truckCount})`} onPress={() => navigation.navigate('Trucks')} />
        <Row icon="file-document-outline" label="Documents" onPress={() => navigation.navigate('Licence')} />
      </Group>

      <Group title="My Activity">
        <Row icon="clipboard-list-outline" label={t('myServices')} onPress={() => navigation.navigate('Tabs', { screen: 'Services' })} />
        <Row icon="history" label="Service History" onPress={() => navigation.navigate('Tabs', { screen: 'Services', params: { tab: 'history' } })} />
        <Row icon="cash-multiple" label="Payment History" onPress={() => navigation.navigate('Payments')} />
        <Row icon="shield-alert" label="Safety & Rest Reminders" onPress={() => navigation.navigate('Safety')} />
      </Group>

      <Group title="Support">
        <Row icon="robot" label={t('assistant')} onPress={() => navigation.navigate('Assistant')} />
        <Row icon="help-circle-outline" label="Help" onPress={() => navigation.navigate('Info', { kind: 'help' })} />
        <Row icon="alert-circle-outline" label="Report a Problem" onPress={() => navigation.navigate('Report', {})} />
      </Group>

      <Group title="Settings and Legal">
        <Row icon="cog" label="Settings" onPress={() => navigation.navigate('Settings')} />
        <Row icon="translate" label={t('language')} onPress={() => navigation.navigate('Settings')} />
        <Row icon="bell-outline" label={t('notifications')} onPress={() => navigation.navigate('Settings')} />
        <Row icon="map-marker-outline" label="Location" onPress={() => navigation.navigate('Settings')} />
        <Row icon="lock-outline" label="Privacy Policy" onPress={() => navigation.navigate('Info', { kind: 'privacy' })} />
        <Row icon="file-document-outline" label="Terms and Conditions" onPress={() => navigation.navigate('Info', { kind: 'terms' })} />
      </Group>

      <Card>
        <Row icon="logout" label={t('logout')} danger onPress={() => confirmLogout('Log out?', 'You will need a verification code to log in again. Unsent offline data on this phone will be removed.', 'Log out', signOut)} />
      </Card>
      <View style={{ alignItems: 'center', marginTop: spacing.lg }}>
        <Logo size={44} />
        <Text style={{ textAlign: 'center', color: colors.textMuted, marginTop: spacing.sm }}>SaarthiMitra Driver · v1.0.0</Text>
      </View>
    </Screen>
  );
}
