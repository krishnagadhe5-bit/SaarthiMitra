import React, { useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, font, spacing } from '../../constants/theme';
import { Badge, Button, Card, KeyValue, Notice, Screen, SectionHeader, Toggle } from '../../components/ui';
import { SourceTag } from '../../components/SourceTag';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useDriverLogs } from '../../hooks/useDriverLogs';
import { mapsLink, openSettings, type PermissionState } from '../../services/location';
import { LiveShareError } from '../../sharing/liveShare';
import { readCurrentPoint } from '../../sharing/livePoint';
import { getShareStatus, startSharing, stopSharing, subscribeShare, UPDATE_INTERVAL_MS, type ShareStatus } from '../../sharing/liveShareRunner';
import { liveShareStatus } from '../../config/services';
import { formatDateTime, timeAgo } from '../../utils/format';
import type { LiveShareState } from '../../types/logs';
import type { Tone } from '../../utils/format';
import type { MainScreen } from '../../navigation/types';

const LIVE_LABEL: Record<LiveShareState, { label: string; tone: Tone }> = {
  UNAVAILABLE: { label: 'Unavailable', tone: 'warning' },
  INACTIVE: { label: 'Not sharing', tone: 'neutral' },
  ACTIVE: { label: 'Sharing', tone: 'success' },
};

const PERMISSION_LABEL: Record<PermissionState, { label: string; tone: Tone }> = {
  granted: { label: 'Allowed', tone: 'success' },
  denied: { label: 'Not allowed', tone: 'warning' },
  blocked: { label: 'Blocked in phone settings', tone: 'danger' },
  unknown: { label: 'Not asked yet', tone: 'neutral' },
};

/**
 * Sharing the truck's location.
 *  - Phone permission: the real state, with a way to allow it.
 *  - Live sharing (temporary link): needs a live-share service. It becomes available when that service is
 *    configured; sharing only starts after the driver agrees, updates while the journey runs and the app is open,
 *    and can be stopped at any time. The state shown is the real state of the session.
 *  - Share once: sends the current GPS point through the phone's share menu (works without any service).
 */
export function ShareLocationScreen(_props: MainScreen<'ShareLocation'>) {
  const { location, locationPermission, locationUpdatedAt, refreshLocation, locating, tx } = useApp();
  const { profile } = useAuth();
  const { journey } = useDriverLogs();
  const userId = profile?.id ?? null;
  const [share, setShare] = useState<ShareStatus>(getShareStatus());
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeShare(setShare), []);

  const perm = PERMISSION_LABEL[locationPermission];
  const live = LIVE_LABEL[share.state];
  const configured = liveShareStatus().configured;
  const canStart = configured && !!journey && locationPermission === 'granted' && consent && share.state === 'INACTIVE';

  const allow = async () => {
    if (locationPermission === 'blocked') return openSettings();
    await refreshLocation(true);
  };

  const start = async () => {
    if (!userId || !journey) return;
    setBusy(true);
    try {
      await startSharing({ userId, journeyId: journey.id, consent: true, getPoint: readCurrentPoint });
    } catch (e) {
      Alert.alert('Could not start sharing', e instanceof LiveShareError || e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!userId) return;
    setBusy(true);
    const { closedOnService } = await stopSharing(userId);
    setBusy(false);
    setConsent(false);
    if (!closedOnService) Alert.alert('Sharing stopped on this phone', 'The live-share service could not be reached to close the link. It will expire on its own, but anyone with the link may still see the last position until then.');
  };

  const shareLink = async () => {
    if (!share.session) return;
    try {
      await Share.share({ message: `${tx('Follow my journey live')}: ${share.session.url}` });
    } catch {
      Alert.alert('Could not share', 'The share sheet could not be opened.');
    }
  };

  const shareOnce = async () => {
    if (!location) return Alert.alert('Location needed', 'Allow location and refresh your position first.');
    try {
      await Share.share({ message: `${tx('My location')} (${tx('shared once, not live')}): ${mapsLink(location)}` });
    } catch {
      Alert.alert('Could not share', 'The share sheet could not be opened.');
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} contentStyle={{ paddingBottom: spacing.xl }}>
      <SectionHeader title="Phone location permission" />
      <Card>
        <View style={st.rowBetween}>
          <Text style={st.title}>Location permission</Text>
          <Badge label={perm.label} tone={perm.tone} />
        </View>
        <View style={{ marginTop: spacing.sm }}><SourceTag source="DEVICE" /></View>
        {locationPermission !== 'granted' ? (
          <Button small title={locationPermission === 'blocked' ? 'Open settings' : 'Allow location'} icon="map-marker-check-outline" loading={locating} onPress={allow} style={{ marginTop: spacing.md }} />
        ) : null}
      </Card>

      <SectionHeader title="Live location sharing" />
      <Card tone={share.state === 'ACTIVE' ? 'success' : 'warning'}>
        <View style={st.rowBetween}>
          <Text style={st.title}>Live sharing</Text>
          <Badge label={live.label} tone={live.tone} />
        </View>

        {!configured ? (
          <>
            <View style={{ marginTop: spacing.sm }}><SourceTag source="AWAITING" /></View>
            <Text style={st.text}>Live sharing needs a service that receives your location. None is connected yet, so your location is NOT being shared with anyone.</Text>
            <Text style={st.hint}>{liveShareStatus().missing}</Text>
          </>
        ) : share.state === 'ACTIVE' && share.session ? (
          <>
            <Text style={st.text}>Your location is being sent while this app is open. Anyone with the link below can see where you are until you stop or it expires.</Text>
            <KeyValue label="Link expires" value={formatDateTime(share.session.expiresAt)} />
            <KeyValue label="Last position sent" value={share.lastUpdateAt ? tx(timeAgo(share.lastUpdateAt)) : tx('Not yet')} />
            <Text style={st.hint}>{tx('Sent every')} {UPDATE_INTERVAL_MS / 1000} s · {tx('only while the app is open')}</Text>
            {share.lastError ? <Notice tone="warning" text={`${tx('The last update failed')}: ${share.lastError}`} /> : null}
            <Button title="Share link" icon="link-variant" onPress={shareLink} style={{ marginTop: spacing.md }} />
            <Button title="Stop sharing" icon="stop-circle-outline" variant="secondary" loading={busy} onPress={stop} style={{ marginTop: spacing.sm }} />
          </>
        ) : (
          <>
            {!journey ? <Notice tone="info" text="Start a journey first. Live sharing follows the journey that is in progress." /> : null}
            <Text style={st.text}>If you agree, a temporary link is created that shows your position to anyone you give it to. It updates while your journey runs and this app is open, and you can stop at any time.</Text>
            <Toggle label="I agree to share my live location" value={consent} onChange={setConsent} />
            <Button title="Start live sharing" icon="share-variant" variant="accent" disabled={!canStart} loading={busy} onPress={start} />
            {locationPermission !== 'granted' ? <Text style={st.hint}>Allow location above to start sharing.</Text> : null}
          </>
        )}
      </Card>

      <SectionHeader title="Share my location once" />
      <Card>
        <View style={{ marginBottom: spacing.sm }}><SourceTag source="DEVICE" /></View>
        {location ? (
          <>
            <KeyValue label="Latitude" value={location.lat.toFixed(5)} />
            <KeyValue label="Longitude" value={location.lng.toFixed(5)} />
            <KeyValue label="Source" value={location.source === 'MANUAL' ? 'Chosen by you' : 'GPS'} />
            {locationUpdatedAt ? <KeyValue label="Updated" value={tx(timeAgo(locationUpdatedAt))} /> : null}
            <Text style={st.text}>This opens the share menu of your phone with a map link of this position. It is sent once, from this moment – it does not update as you move.</Text>
            <Button title="Share current location" icon="map-marker-radius-outline" onPress={shareOnce} style={{ marginTop: spacing.md }} />
          </>
        ) : (
          <Notice tone="warning" text="Your location is not available yet. Allow location above, then try again." />
        )}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flex: 1, fontSize: font.body, fontWeight: '800', color: colors.text },
  text: { fontSize: font.small, color: colors.text, marginTop: spacing.sm, lineHeight: 20 },
  hint: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs, lineHeight: 17 },
});
