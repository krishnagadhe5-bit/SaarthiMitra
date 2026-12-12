import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';
import { Badge, Button, Card, Icon, KeyValue } from './ui';
import { formatDateTime, timeAgo } from '../utils/format';
import { isPendingTooOld } from '../services/emergencyRules';
import type { PendingEmergency } from '../services/emergency';
import type { BreakdownInput, TyreInput } from '../api/endpoints';
import { labelOf, BREAKDOWN_CATEGORIES } from '../constants/options';
import { useApp } from '../context/AppContext';

/** Short, plain-language reason (no URLs or technical text). */
export function reasonOf(p: PendingEmergency): string {
  const e = (p.lastError ?? '').toLowerCase();
  if (e.includes('not connected')) return 'The request service is not connected yet.';
  if (e.includes('internet') || e.includes('network') || e.includes('reach')) return 'There is no connection to the service right now.';
  return 'It could not be delivered yet.';
}

/** Queued requests older than 30 minutes are not re-sent automatically. */
const tooOld = (p: PendingEmergency) => isPendingTooOld(p.createdAt);
const TOO_OLD_TEXT = 'Not sent: older than 30 minutes';

export const pendingTitle = (p: PendingEmergency) => (p.kind === 'BREAKDOWN' ? 'SOS Request Not Sent' : 'Tyre Request Not Sent');

export interface PendingActions {
  onRetry: () => void;
  /** Takes a fresh GPS fix and sends the saved request again (for requests older than 30 minutes). */
  onResend: () => void;
  onSms: () => void;
  onDiscard: () => void;
  retrying: boolean;
}

function summaryOf(p: PendingEmergency): string {
  if (p.kind === 'BREAKDOWN') return labelOf(BREAKDOWN_CATEGORIES, (p.input as BreakdownInput).category);
  const t = p.input as TyreInput;
  return `${t.tyreSize} · ${t.quantityRequired}${t.preferredShop ? ` · ${t.preferredShop.name}` : ''}`;
}

/**
 * Compact notification for requests saved on the phone but never delivered. One banner covers all of them
 * (a summary when there are several): short title, one-line reason, Retry and Details.
 * Details expands inline to show each request with Send by SMS and Discard.
 *
 * The × only hides the banner for this visit; the unresolved request is never lost – a small "not sent" chip
 * stays on screen, and every request is always listed in My Services → Pending.
 */
export function PendingBanner({ items, actionsFor, retrying, onRetry }: {
  items: PendingEmergency[]; actionsFor: (p: PendingEmergency) => PendingActions; retrying: boolean; onRetry: () => void;
}) {
  const { tx } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (!items.length) return null;
  const many = items.length > 1;

  if (hidden) {
    return (
      <Pressable onPress={() => setHidden(false)} accessibilityRole="button" style={st.chip}>
        <Icon name="alert-circle-outline" size={16} color={colors.warningText} />
        <Text style={st.chipText}>{many ? `${items.length} requests not sent` : pendingTitle(items[0])}</Text>
        <Text style={st.chipLink}>Show</Text>
      </Pressable>
    );
  }

  return (
    <View style={st.banner} accessibilityRole="alert">
      <View style={st.row}>
        <Icon name="alert-circle-outline" size={20} color={colors.warningText} />
        <View style={{ flex: 1, marginHorizontal: spacing.sm }}>
          <Text style={st.title} numberOfLines={1}>{many ? `${items.length} requests not sent` : pendingTitle(items[0])}</Text>
          <Text style={st.text} numberOfLines={2}>{many ? tx('Saved on this device. None has been delivered.') : `${tooOld(items[0]) ? tx(TOO_OLD_TEXT) : tx(reasonOf(items[0]))} · ${tx(timeAgo(items[0].createdAt))}`}</Text>
        </View>
        <Pressable onPress={() => setHidden(true)} hitSlop={12} accessibilityLabel="Dismiss"><Icon name="close" size={18} color={colors.textMuted} /></Pressable>
      </View>
      <View style={st.actions}>
        {items.some((p) => !tooOld(p)) ? <Pressable onPress={onRetry} disabled={retrying} accessibilityRole="button" hitSlop={6}><Text style={st.action}>{retrying ? '…' : 'Retry'}</Text></Pressable> : null}
        {items.some(tooOld) ? <Pressable onPress={() => actionsFor(items.find(tooOld)!).onResend()} accessibilityRole="button" hitSlop={6}><Text style={st.action}>Send again with my current location</Text></Pressable> : null}
        <Pressable onPress={() => setExpanded((e) => !e)} accessibilityRole="button" accessibilityState={{ expanded }} hitSlop={6} style={st.detailsBtn}>
          <Text style={st.action}>Details</Text>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
        </Pressable>
      </View>

      {expanded ? (
        <View style={st.panel}>
          {items.map((p) => {
            const a = actionsFor(p);
            return (
              <View key={p.localId} style={st.item}>
                <Text style={st.itemTitle}>{p.kind === 'BREAKDOWN' ? 'Emergency SOS' : 'Tyre Burst'} · {summaryOf(p)}</Text>
                <Text style={st.itemMeta}>{formatDateTime(p.createdAt)} ({timeAgo(p.createdAt)})</Text>
                <Text style={st.itemMeta}>{tx('Status')}: {tooOld(p) ? tx(TOO_OLD_TEXT) : `${tx('Not sent')} · ${tx(reasonOf(p))}`}</Text>
                {p.state === 'SMS_OPENED' ? <Text style={st.itemMeta}>{tx('SMS app was opened. Delivery is not confirmed.')}</Text> : null}
                <View style={st.itemActions}>
                  {tooOld(p) ? <Pressable onPress={a.onResend} accessibilityRole="button" hitSlop={6}><Text style={st.action}>Send again with my current location</Text></Pressable> : null}
                  <Pressable onPress={a.onSms} accessibilityRole="button" hitSlop={6}><Text style={st.action}>Send by SMS</Text></Pressable>
                  <Pressable onPress={a.onDiscard} accessibilityRole="button" hitSlop={6}><Text style={[st.action, { color: colors.danger }]}>Discard</Text></Pressable>
                </View>
              </View>
            );
          })}
          <Text style={st.note}>No mechanic or shop has received these requests. For danger to life call 112.</Text>
        </View>
      ) : null}
    </View>
  );
}

function PendingDetails({ p }: { p: PendingEmergency }) {
  return (
    <View style={{ marginTop: spacing.sm }}>
      <KeyValue label="Request type" value={p.kind === 'BREAKDOWN' ? 'Emergency SOS' : 'Tyre Burst'} />
      <KeyValue label="Details" value={summaryOf(p)} />
      <KeyValue label="Saved" value={`${formatDateTime(p.createdAt)} (${timeAgo(p.createdAt)})`} />
      <KeyValue label="Status" value={tooOld(p) ? TOO_OLD_TEXT : 'Not sent – saved on this phone'} />
      <KeyValue label="Reason" value={reasonOf(p)} />
      {p.attempts > 1 ? <KeyValue label="Attempts" value={String(p.attempts)} /> : null}
      {p.state === 'SMS_OPENED' ? <KeyValue label="SMS" value="SMS app was opened. Delivery is not confirmed." /> : null}
      <Text style={st.note}>No mechanic or shop has received this request. For danger to life call 112.</Text>
    </View>
  );
}

/** Full card used in My Services → Pending. */
export function PendingRequestCard({ p, actions }: { p: PendingEmergency; actions: PendingActions }) {
  const [open, setOpen] = useState(false);
  return (
    <Card tone="warning">
      <View style={st.row}>
        <Icon name={p.kind === 'BREAKDOWN' ? 'alarm-light' : 'tire'} size={22} color={p.kind === 'BREAKDOWN' ? colors.danger : colors.secondary} />
        <Text style={[st.title, { flex: 1, marginLeft: spacing.sm }]}>{p.kind === 'BREAKDOWN' ? 'Emergency SOS' : 'Tyre Burst'}</Text>
        <Badge label="Not sent" tone="warning" />
      </View>
      <Text style={st.text}>{summaryOf(p)} · {formatDateTime(p.createdAt)}</Text>
      <Text style={st.text}>{reasonOf(p)}</Text>
      <Text style={st.text}>{timeAgo(p.createdAt)}</Text>
      <Pressable onPress={() => setOpen((o) => !o)} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
        <Text style={st.action}>{open ? 'Hide details' : 'View Details →'}</Text>
      </Pressable>
      {open ? <PendingDetails p={p} /> : null}
      <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
        {tooOld(p) ? (
          <>
            <Text style={st.text}>{TOO_OLD_TEXT}. Your location may have changed, so it is not sent automatically.</Text>
            <Button small title="Send again with my current location" icon="crosshairs-gps" onPress={actions.onResend} />
          </>
        ) : <Button small title="Try sending again" icon="send" loading={actions.retrying} onPress={actions.onRetry} />}
        <Button small title="Send by SMS" icon="message-text" variant="secondary" onPress={actions.onSms} />
        <Button small title="Discard Request" icon="delete-outline" variant="ghost" onPress={actions.onDiscard} />
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  banner: { backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning, borderRadius: radius.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: font.body, fontWeight: '800', color: colors.text },
  text: { fontSize: font.small, color: colors.text, marginTop: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl, marginTop: 6, paddingLeft: 28 },
  detailsBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  action: { fontSize: font.small, fontWeight: '800', color: colors.primary },
  panel: { marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.warning, paddingTop: spacing.sm },
  item: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  itemTitle: { fontSize: font.small, fontWeight: '800', color: colors.text },
  itemMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 },
  itemActions: { flexDirection: 'row', gap: spacing.xl, marginTop: 6 },
  note: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm, lineHeight: 17 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.text },
  chipLink: { fontSize: 13, fontWeight: '800', color: colors.primary },
});
