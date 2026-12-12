import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { colors, font, radius, spacing } from '../../constants/theme';
import { Button, Card, ErrorState, Icon, KeyValue, Loader, Screen, StatusBadge } from '../../components/ui';
import { api } from '../../api/endpoints';
import { useApp } from '../../context/AppContext';
import { formatDateTime, requestTypeLabel } from '../../utils/format';
import type { ServiceRequest } from '../../types';
import type { MainScreen } from '../../navigation/types';

/** Confirmation shown right after an SOS / tyre / mechanic request is sent. */
export function RequestSentScreen({ route, navigation }: MainScreen<'RequestSent'>) {
  const { id, publicId } = route.params;
  const { t } = useApp();
  const [r, setR] = useState<ServiceRequest | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api.request(id).then((x) => { setR(x); setFailed(false); }).catch(() => setFailed(true));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (failed && !r) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        {/* The submit itself succeeded; only the details screen could not load. */}
        <View style={st.hero}>
          <View style={[st.circle, { backgroundColor: colors.success }]}><Icon name="check" size={44} color={colors.textInverse} /></View>
          <Text style={st.title}>{publicId ? `Your SOS was received (ID ${publicId})` : 'Your request was received'}</Text>
          <Text style={st.sub}>Details could not be loaded right now. Check My Services for its status.</Text>
        </View>
        <ErrorState text="Request details are not available yet." onRetry={load} />
        <Button title="Track this request" icon="map-marker-path" onPress={() => navigation.replace('RequestDetail', { id })} />
        <Button title={t('home')} variant="ghost" onPress={() => navigation.popToTop()} style={{ marginTop: spacing.sm }} />
      </Screen>
    );
  }
  if (!r) return <Loader />;
  const emergency = r.type === 'BREAKDOWN';
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <View style={st.hero}>
        <View style={[st.circle, { backgroundColor: emergency ? colors.danger : colors.secondary }]}>
          <Icon name="check" size={44} color={emergency ? colors.textInverse : colors.onSecondary} />
        </View>
        <Text style={st.title}>{emergency ? 'SOS request sent' : 'Request sent'}</Text>
        <Text style={st.sub}>{requestTypeLabel(r.type)} · {r.publicId}</Text>
      </View>

      <Card>
        <View style={{ marginBottom: spacing.sm }}><StatusBadge status={r.status} label={r.statusLabel} /></View>
        <KeyValue label="Request ID" value={r.publicId} />
        <KeyValue label="Sent" value={formatDateTime(r.createdAt)} />
        <KeyValue label="Location" value={r.location?.address || (r.location ? `${r.location.lat.toFixed(4)}, ${r.location.lng.toFixed(4)}` : null)} />
        <KeyValue label="Truck" value={r.truck?.registrationNumber ?? null} />
        {r.assignment?.provider ? <KeyValue label="Assigned to" value={`${r.assignment.provider.name}`} /> : null}
      </Card>

      <Button title="Track this request" icon="map-marker-path" onPress={() => navigation.replace('RequestDetail', { id: r.id })} />
      <Button title={t('home')} variant="ghost" onPress={() => navigation.popToTop()} style={{ marginTop: spacing.sm }} />
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { alignItems: 'center', marginVertical: spacing.xl },
  circle: { width: 88, height: 88, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: font.h1, fontWeight: '800', color: colors.text, marginTop: spacing.lg },
  sub: { fontSize: font.small, color: colors.textMuted, marginTop: 4 },
});
