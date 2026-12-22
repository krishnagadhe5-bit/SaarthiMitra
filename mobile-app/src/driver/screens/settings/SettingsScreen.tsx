import React from 'react';
import { Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainStackParams } from '../../navigation/types';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Badge, Button, Card, Icon, Screen, SectionHeader, Toggle } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import { useConfirmLogout } from '../../hooks/useConfirmLogout';
import { useAuth } from '../../context/AuthContext';
import { runOrQueue, flushQueue, removeAction } from '../../services/offlineQueue';
import { openSettings, type PermissionState } from '../../services/location';
import { LOCAL_MODE } from '../../local/config';
import { resetLocalDb } from '../../local/store';
import { clearAllDriverData } from '../../data';
import { LanguageSelector } from '../../components/LanguageSelector';
import { Logo } from '../../components/cards';
import { formatDateTime } from '../../utils/format';
import type { DriverProfile } from '../../types';

const PERMISSION_LABEL: Record<PermissionState, string> = { granted: 'Allowed', denied: 'Not allowed', blocked: 'Blocked', unknown: 'Not asked yet' };

export function SettingsScreen() {
  const { t, locationPermission, refreshLocation, queue, serverConfig, isOnline } = useApp();
  const { profile, setProfile, signOut } = useAuth();
  const confirmLogout = useConfirmLogout();
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParams>>();
  if (!profile) return null;

  const update = async (body: Record<string, unknown>, label: string) => {
    try {
      const r = await runOrQueue<DriverProfile>(label, 'PUT', '/drivers/me', body);
      if (r.result) setProfile(r.result);
      else if (r.queued) {
        const prefs = body.notificationPrefs as DriverProfile['notificationPrefs'] | undefined;
        setProfile({ ...profile, ...(body as Partial<DriverProfile>), notificationPrefs: { ...profile.notificationPrefs, ...(prefs ?? {}) } });
      }
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <SectionHeader title="Language" />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 16, color: colors.text }}>App language</Text>
          <LanguageSelector />
        </View>
      </Card>

      <SectionHeader title="Notifications" />
      <Card>
        <Toggle label="Service updates" description="Mechanic assigned, shop responses, completion" value={profile.notificationPrefs.service !== false}
          onChange={(v) => update({ notificationPrefs: { service: v } }, 'Notification settings')} />
        <Toggle label="Announcements" value={profile.notificationPrefs.announcements !== false}
          onChange={(v) => update({ notificationPrefs: { announcements: v } }, 'Notification settings')} />
        {!serverConfig?.pushNotifications ? <Text style={{ color: colors.textMuted }}>Push notifications are not set up yet; updates appear inside the app.</Text> : null}
      </Card>

      <SectionHeader title="Location" />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, color: colors.text }}>Location permission</Text>
          <Badge label={PERMISSION_LABEL[locationPermission]} tone={locationPermission === 'granted' ? 'success' : locationPermission === 'blocked' ? 'danger' : 'warning'} />
        </View>
        <Text style={{ fontSize: 16, color: colors.text, marginTop: spacing.sm }}>Who can see your location</Text>
        <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>When you send a request, available mechanics nearby see the problem, your photos and your approximate area. Only the mechanic who accepts it sees your name, phone number, truck number and exact location.</Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button small title="Check permission" variant="secondary" onPress={() => refreshLocation(true)} style={{ flex: 1 }} />
          <Button small title="Phone settings" variant="ghost" onPress={openSettings} style={{ flex: 1 }} />
        </View>
      </Card>

      <SectionHeader title="Offline sync" />
      <Card>
        {queue.length === 0 ? <Text style={{ color: colors.textMuted }}>Everything is synced.</Text> : queue.map((q) => (
          <View key={q.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.neutralSoft }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1, marginRight: spacing.sm }}>{q.label}</Text>
              <Badge label={q.status === 'FAILED' ? 'Failed' : 'Waiting'} tone={q.status === 'FAILED' ? 'danger' : 'warning'} />
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatDateTime(q.createdAt)}{q.lastError ? ` · ${q.lastError}` : ''}</Text>
            {q.status === 'FAILED' ? <Button small title="Remove" variant="ghost" onPress={() => removeAction(q.id)} /> : null}
          </View>
        ))}
        {queue.length ? <Button small title="Sync now" icon="refresh" disabled={!isOnline} onPress={() => flushQueue()} style={{ marginTop: spacing.sm }} /> : null}
      </Card>

      {!LOCAL_MODE ? (
        <>
          <SectionHeader title="Account Management" />
          <Card>
            <Pressable onPress={() => navigation.navigate('DeleteAccount')} accessibilityRole="button" accessibilityLabel="Delete Account"
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="trash-can-outline" size={22} color={colors.danger} />
              </View>
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.danger }}>Delete Account</Text>
                <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>Deleting your account will permanently remove your account and associated personal information, subject to applicable legal and record-retention requirements.</Text>
              </View>
              <Icon name="chevron-right" size={22} color={colors.textMuted} />
            </Pressable>
          </Card>
        </>
      ) : null}

      <SectionHeader title="About this build" />
      <Card>
        <View style={{ alignItems: 'center', marginBottom: spacing.md }}>
          <Logo size={64} stacked />
          <Text style={{ color: colors.textMuted, marginTop: 4, textAlign: 'center' }}>{t('tagline')}</Text>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{LOCAL_MODE ? 'Mode: Local – no SaarthiMitra server is connected. Your profile and trucks are stored on this phone.' : 'Mode: Connected to server'}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>{LOCAL_MODE ? 'Login: dummy OTP (SMS is not connected) – not real verification.' : `OTP: ${serverConfig?.otpMode ?? 'unknown'}`}</Text>
        {LOCAL_MODE ? <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>Nearby places: real data from OpenStreetMap (not verified by SaarthiMitra).</Text> : null}
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>Requests: {serverConfig?.requestsEnabled === false ? 'cannot be sent yet – saved on this phone only' : 'sent to the SaarthiMitra service'}</Text>
        {LOCAL_MODE ? (
          <Button small title="Delete local data" icon="delete-outline" variant="secondary" style={{ marginTop: spacing.md }}
            onPress={() => confirmLogout('Delete local data?', 'This removes your account, trucks, documents, saved requests, fuel log, journeys, FASTag and toll entries from this phone and logs you out.', 'Delete', async () => { await resetLocalDb(); await clearAllDriverData(); await signOut(); })} />
        ) : null}
      </Card>
    </Screen>
  );
}
