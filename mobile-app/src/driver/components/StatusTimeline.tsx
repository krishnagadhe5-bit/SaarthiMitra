import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, font, spacing } from '../constants/theme';
import type { HistoryEntry } from '../types';
import { formatDateTime, toneColors, toneOf } from '../utils/format';
import { Badge } from './ui';

const BREAKDOWN_FLOW = ['REQUESTED', 'SEARCHING_FOR_MECHANIC', 'MECHANIC_ASSIGNED', 'MECHANIC_ACCEPTED', 'MECHANIC_ON_THE_WAY', 'MECHANIC_ARRIVED', 'SERVICE_IN_PROGRESS', 'SERVICE_COMPLETED'];
const MECHANIC_FLOW = ['REQUESTED', 'MECHANIC_ASSIGNED', 'MECHANIC_ACCEPTED', 'MECHANIC_ON_THE_WAY', 'MECHANIC_ARRIVED', 'SERVICE_IN_PROGRESS', 'SERVICE_COMPLETED'];
const TYRE_FLOW = ['REQUESTED', 'SHOPS_NOTIFIED', 'SHOP_RESPONSES_RECEIVED', 'SHOP_SELECTED', 'REQUEST_CONFIRMED', 'FITTING_ASSIGNED', 'SERVICE_IN_PROGRESS', 'SERVICE_COMPLETED'];

const SHORT: Record<string, string> = {
  REQUESTED: 'Requested',
  SEARCHING_FOR_MECHANIC: 'Searching for mechanic',
  MECHANIC_ASSIGNED: 'Mechanic assigned',
  MECHANIC_ACCEPTED: 'Mechanic accepted',
  MECHANIC_ON_THE_WAY: 'On the way',
  MECHANIC_ARRIVED: 'Arrived',
  SERVICE_IN_PROGRESS: 'Service in progress',
  SERVICE_COMPLETED: 'Completed',
  SHOPS_NOTIFIED: 'Nearby shops notified',
  SHOP_RESPONSES_RECEIVED: 'Shop responses',
  SHOP_SELECTED: 'Shop selected',
  REQUEST_CONFIRMED: 'Request confirmed',
  FITTING_ASSIGNED: 'Fitting assistance',
};

/** Progress stepper (top) + full history log with who made each change. */
export function StatusTimeline({ type, status, history, needsFitting }: { type: string; status: string; history: HistoryEntry[]; needsFitting?: boolean }) {
  let flow = type === 'TYRE' ? TYRE_FLOW : type === 'MECHANIC' ? MECHANIC_FLOW : BREAKDOWN_FLOW;
  if (type === 'TYRE' && !needsFitting) flow = flow.filter((x) => x !== 'FITTING_ASSIGNED');
  // Tyre shops are not connected, so shop steps are shown only if this request really went through them.
  if (type === 'TYRE') {
    const SHOP_STEPS = ['SHOPS_NOTIFIED', 'SHOP_RESPONSES_RECEIVED', 'SHOP_SELECTED', 'REQUEST_CONFIRMED'];
    const used = history.some((h) => SHOP_STEPS.includes(h.status)) || SHOP_STEPS.includes(status);
    if (!used) flow = flow.filter((x) => !SHOP_STEPS.includes(x));
  }
  const reached = new Set(history.map((h) => h.status));
  const idx = flow.indexOf(status);
  const terminalBad = idx === -1 && !flow.includes(status);

  return (
    <View>
      {flow.map((step, i) => {
        const done = reached.has(step) || (idx >= 0 && i <= idx);
        const current = step === status;
        const color = current ? colors.accent : done ? colors.success : colors.border;
        return (
          <View key={step} style={st.step}>
            <View style={st.rail}>
              <View style={[st.dot, { backgroundColor: color }, current && st.dotCurrent]} />
              {i < flow.length - 1 ? <View style={[st.line, { backgroundColor: done && !current ? colors.success : colors.border }]} /> : null}
            </View>
            <Text style={[st.stepText, !done && { color: colors.textMuted }, current && { color: colors.accent, fontWeight: '800' }]}>{SHORT[step] || step}</Text>
          </View>
        );
      })}
      {terminalBad ? <View style={{ marginTop: spacing.sm }}><Badge label={status.replace(/_/g, ' ')} tone="danger" /></View> : null}

      <Text style={st.logTitle}>Activity log</Text>
      {[...history].reverse().map((h, i) => (
        <View key={`${h.at}-${i}`} style={st.log}>
          <View style={[st.logBar, { backgroundColor: toneColors[toneOf(h.status)].fg }]} />
          <View style={{ flex: 1 }}>
            <Text style={st.logLabel}>{h.label}</Text>
            {h.note ? <Text style={st.logNote}>{h.note}</Text> : null}
            <Text style={st.logMeta}>
              {formatDateTime(h.at)} · {h.actorType === 'SIMULATOR' ? 'TEST SIMULATION (not a real provider)' : h.actorType.toLowerCase()}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 34 },
  rail: { width: 24, alignItems: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, marginTop: 3 },
  dotCurrent: { width: 18, height: 18, borderRadius: 9, marginTop: 1, borderWidth: 3, borderColor: colors.infoSoft },
  line: { width: 3, flex: 1, minHeight: 16 },
  stepText: { fontSize: font.small, color: colors.text, marginLeft: spacing.sm, fontWeight: '600', paddingTop: 1 },
  logTitle: { fontSize: font.body, fontWeight: '800', color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm },
  log: { flexDirection: 'row', marginBottom: spacing.sm },
  logBar: { width: 4, borderRadius: 2, marginRight: spacing.sm },
  logLabel: { fontSize: font.small, fontWeight: '700', color: colors.text },
  logNote: { fontSize: font.small, color: colors.text, marginTop: 2 },
  logMeta: { fontSize: font.tiny, color: colors.textMuted, marginTop: 2 },
});
