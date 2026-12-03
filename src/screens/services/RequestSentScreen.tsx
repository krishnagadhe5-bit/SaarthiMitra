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
  const { id } = route.params;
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
        <ErrorState text="The request details could not be loaded. Check My Services for its status." onRetry={load} />
        <Button title={t('home')} variant="ghost" onPress={() => navigation.popToTop()} />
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
