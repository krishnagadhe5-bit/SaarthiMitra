import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Image, Pressable, Switch, Text, View, useWindowDimensions } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, ChoiceChips } from "./ui";
import { DISTANCES } from "../lib/validation";
import { JOB_STEPS } from "../types";
import type { JobStatus, MechanicView, Notice, NoticeKind, RequestView } from "../types";
import type { RequestFeed } from "../lib/api";
import { rupees, timeAgo } from "../lib/geo";
import { colors, elevated, font, radius, space } from "../theme";
import { Logo } from "./Brand";

type IconName = keyof typeof Ionicons.glyphMap;
const NUM = { fontVariant: ["tabular-nums" as const] };
/** At or above this system font scale, side-by-side layouts stack so text can wrap instead of clipping. */
const STACK_AT_FONT_SCALE = 1.3;

/** Respects the system "Remove animations" setting. */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Slow radar-style pulse marking a live feed. Static dot when motion is reduced. */
export function LivePulse({ color, size = 10 }: { color: string; size?: number }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 1800, easing: Easing.out(Easing.exp), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, t]);
  const ring = size * 2.6;
  return (
    <View style={{ width: ring, height: ring, alignItems: "center", justifyContent: "center" }} importantForAccessibility="no-hide-descendants">
      {!reduce && (
        <Animated.View style={{ position: "absolute", width: ring, height: ring, borderRadius: ring / 2, backgroundColor: color,
          opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
          transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }} />
      )}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

function Tile({ icon, bg, fg, size = 44 }: { icon: IconName; bg: string; fg: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}><Ionicons name={icon} size={Math.round(size * 0.5)} color={fg} /></View>;
}

export const DemoTag = () => (
  <View style={{ alignSelf: "flex-start", backgroundColor: colors.orangeSoft, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1, borderWidth: 1, borderColor: colors.orangeLine }} accessible accessibilityLabel="Demo sample, not a real request">
    <Text style={{ color: colors.orangeInk, fontSize: font.xs - 1, fontWeight: "800", letterSpacing: 0.4 }}>DEMO</Text>
  </View>
);

// ---------- A + B: header (brand, notifications, profile), greeting and availability ----------
export function DutyBand({ me, busy, unread, onToggle, onProfile, onNotifications }: { me: MechanicView; busy: boolean; unread: number; onToggle: (v: boolean) => void; onProfile: () => void; onNotifications: () => void }) {
  const insets = useSafeAreaInsets();
  const on = me.availability.available;
  const first = me.personal.fullName.trim().split(" ")[0] || "Mechanic";
  const photo = me.personal.photo && !me.personal.photo.startsWith("sample:") ? me.personal.photo : undefined;
  const place = me.garage.name || [me.garage.city, me.garage.state].filter(Boolean).join(", ");
  return (
    <View style={{ backgroundColor: colors.blue, paddingTop: insets.top + space.xs, paddingHorizontal: space.lg, paddingBottom: 40, gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <View style={{ flex: 1 }}><Logo light size={20} /></View>
        <Pressable onPress={onNotifications} accessibilityRole="button" accessibilityLabel={unread ? `Notifications, ${unread} unread` : "Notifications"}
          android_ripple={{ color: "rgba(255,255,255,.25)", borderless: true, radius: 24 }}
          style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="notifications-outline" size={24} color={colors.onBlue} />
          {unread > 0 && (
            <View importantForAccessibility="no-hide-descendants" style={{ position: "absolute", top: 6, left: 26, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.orange, borderWidth: 1.5, borderColor: colors.blue, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 10, lineHeight: 13, fontWeight: "800", color: colors.ink }}>{unread > 99 ? "99+" : unread}</Text>
            </View>
          )}
        </Pressable>
        <Pressable onPress={onProfile} accessibilityRole="button" accessibilityLabel="Open Profile" style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
          {({ pressed }) => (
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", overflow: "hidden", opacity: pressed ? 0.85 : 1 }}>
              {photo ? <Image source={{ uri: photo }} style={{ width: 40, height: 40 }} accessibilityIgnoresInvertColors /> : <Text style={{ color: colors.blue, fontWeight: "800", fontSize: font.md + 1 }}>{first[0].toUpperCase()}</Text>}
            </View>
          )}
        </Pressable>
      </View>

      <View style={{ gap: 2 }}>
        <Text style={{ color: colors.onBlue, fontSize: font.xl + 2, lineHeight: 30, fontWeight: "800" }} accessibilityRole="header">Namaste, {first}</Text>
        {place ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name={me.garage.name ? "business-outline" : "location-outline"} size={15} color={colors.onBlueMuted} />
            <Text style={{ flex: 1, color: colors.onBlueMuted, fontSize: font.sm, lineHeight: 19 }} numberOfLines={2}>{place}</Text>
          </View>
        ) : null}
      </View>

      <Pressable onPress={() => onToggle(!on)} disabled={busy} accessibilityRole="switch" accessibilityState={{ checked: on, disabled: busy, busy }}
        accessibilityLabel={on ? "Available. Nearby drivers can send you requests" : "Off duty. New requests are paused"}
        android_ripple={{ color: "rgba(255,255,255,.12)" }}
        style={{ flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.blueDark, borderRadius: radius.lg, paddingVertical: space.md, paddingLeft: space.md, paddingRight: space.sm, minHeight: 64 }}>
        <View style={{ width: 26, alignItems: "center" }}>
          {on ? <LivePulse color={colors.greenOnBlue} size={10} /> : <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.onBlueMuted }} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: on ? colors.greenOnBlue : colors.onBlue, fontSize: font.md + 1, lineHeight: 22, fontWeight: "800" }}>{on ? "Available" : "Off duty"}</Text>
          <Text style={{ color: colors.onBlueMuted, fontSize: font.sm - 1, lineHeight: 18 }}>
            {on ? `Drivers within ${me.availability.maxDistanceKm} km can send you requests.` : "New requests are paused."}
          </Text>
        </View>
        <View style={{ width: 56, alignItems: "center" }}>
          {busy ? <ActivityIndicator color="#fff" /> : (
            <Switch value={on} onValueChange={onToggle} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden trackColor={{ false: colors.switchOffOnBlue, true: colors.green }} thumbColor="#fff" />
          )}
        </View>
      </Pressable>
    </View>
  );
}

// ---------- C: emergency dispatch ----------
const panel: StyleProp<ViewStyle> = [{ backgroundColor: colors.card, borderRadius: 20, padding: space.lg, gap: space.lg, borderWidth: 1, borderColor: colors.line }, elevated];

export function DispatchPanel({ feed, maxKm, busy, onView, onGoAvailable, onRange }: { feed: RequestFeed; maxKm: number; busy: boolean; onView: () => void; onGoAvailable: () => void; onRange: (km: number) => void }) {
  const [picking, setPicking] = useState(false);
  if (feed.state === "blocked") {
    const unapproved = feed.reason === "not_approved";
    return (
      <View style={panel}>
        <View style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
          <Tile icon={unapproved ? "shield-outline" : "pause"} bg={colors.greySoft} fg={colors.greyInk} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }} accessibilityRole="header">{unapproved ? "Requests are locked" : "You're off duty"}</Text>
            <Text style={{ fontSize: font.sm, color: colors.muted, lineHeight: 20 }}>
              {unapproved ? "Requests unlock after your profile is verified." : "New requests are paused. Go available when you are ready to take breakdown jobs near you."}
            </Text>
          </View>
        </View>
        {!unapproved && <Button title="Go available" variant="success" icon="radio-button-on" loading={busy} onPress={onGoAvailable} />}
      </View>
    );
  }

  const range = picking ? (
    <View style={{ gap: space.sm }}>
      <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.ink }}>Show drivers within</Text>
      <ChoiceChips options={DISTANCES} value={maxKm} onChange={((km: number) => { setPicking(false); if (km !== maxKm) onRange(km); }) as never} format={((km: number) => `${km} km`) as never} />
    </View>
  ) : <Button title="Increase range" variant="ghost" icon="resize-outline" small loading={busy} onPress={() => setPicking(true)} />;

  const list = feed.requests;
  if (list.length === 0) {
    return (
      <View style={panel}>
        <View style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
          <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" }}><LivePulse color={colors.blue} size={9} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }} accessibilityRole="header">No requests nearby</Text>
            <Text style={{ fontSize: font.sm, color: colors.muted, lineHeight: 20 }}>Stay available. Drivers within {maxKm} km who need help will appear here.</Text>
          </View>
        </View>
        {range}
      </View>
    );
  }

  const near = list[0];
  const n = list.length;
  const headline = n === 1 ? "driver needs help" : "drivers need help";
  return (
    <View style={panel}>
      <View accessible accessibilityRole="summary"
        accessibilityLabel={`${n} ${headline} within ${maxKm} kilometres. Nearest is ${near.distanceKm === null ? "at an unknown distance" : `${near.distanceKm} kilometres away`}: ${near.breakdownType}, ${timeAgo(near.createdAt)}${near.isDemo ? ". Demo sample, not a real request" : ""}.`}
        style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Text style={[{ fontSize: 44, lineHeight: 50, fontWeight: "800", color: colors.ink }, NUM]}>{n}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: font.lg, lineHeight: 23, fontWeight: "800", color: colors.ink }}>{headline}</Text>
            <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted }}>within {maxKm} km of your garage</Text>
          </View>
          <LivePulse color={colors.orange} size={10} />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.orangeSoft, borderRadius: radius.md, padding: space.md }}>
          <Tile icon="navigate" bg="#fff" fg={colors.orangeInk} size={40} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", columnGap: 6, flexWrap: "wrap" }}>
              <Text style={{ fontSize: font.sm, color: colors.orangeInk, fontWeight: "700" }}>Nearest</Text>
              <Text style={[{ fontSize: font.lg + 2, lineHeight: 26, fontWeight: "800", color: colors.ink }, NUM]}>{near.distanceKm === null ? "Distance unknown" : `${near.distanceKm} km`}</Text>
            </View>
            <Text style={{ fontSize: font.sm, lineHeight: 20, color: colors.ink, fontWeight: "600" }}>
              {near.breakdownType}<Text style={{ color: colors.muted, fontWeight: "400" }}>  ·  {timeAgo(near.createdAt)}</Text>
            </Text>
            {near.isDemo && <DemoTag />}
          </View>
        </View>
      </View>

      <Button title={n === 1 ? "View request" : `View ${n} requests`} variant="cta" icon="arrow-forward-circle" onPress={onView} />
      {range}
    </View>
  );
}

// ---------- D: active jobs ----------
/** A truck registration drawn as an Indian number plate. */
/**
 * `use` is the vehicle's registration category from the data (transport = yellow plate, private = white plate).
 * The data has no such field yet, so callers pass nothing and the plate keeps its default look.
 * Never derive `use` from the model, body type or registration string: Indian transport and private plates share the same format.
 */
export type PlateUse = "transport" | "private";
const PLATE_BG: Record<PlateUse, string> = { transport: colors.plateYellow, private: "#fff" };

export function Plate({ reg, use }: { reg: string; use?: PlateUse }) {
  const kind = use === "transport" ? "transport vehicle, " : use === "private" ? "private vehicle, " : "";
  return (
    <View accessible accessibilityLabel={`Truck ${kind}${reg}`}
      style={{ flexDirection: "row", alignSelf: "flex-start", borderWidth: 1.5, borderColor: colors.ink, borderRadius: 5, overflow: "hidden", backgroundColor: use ? PLATE_BG[use] : colors.greySoft /* neutral: category unknown, so neither yellow nor white */ }}>
      <View style={{ backgroundColor: colors.plateBlue, paddingHorizontal: 3, justifyContent: "center" }}><Text style={{ color: "#fff", fontSize: 8, fontWeight: "800" }}>IND</Text></View>
      <Text style={{ paddingHorizontal: 6, paddingVertical: 2, fontSize: font.sm - 1, fontWeight: "800", color: colors.ink, letterSpacing: 0.6 }}>{reg.toUpperCase()}</Text>
    </View>
  );
}

/** Progress track: the four visible steps. Older jobs saved as inspecting / repairing / waiting for parts sit on "arrived". */
export const TRACK: JobStatus[] = ["accepted", "travelling", "arrived", "completed"];
type Tone = { bg: string; fg: string; bar: string; border: string; icon: IconName };
const ORANGE: Omit<Tone, "icon"> = { bg: colors.orangeSoft, fg: colors.orangeInk, bar: colors.orange, border: colors.orangeLine };
const BLUE: Omit<Tone, "icon"> = { bg: colors.blueSoft, fg: colors.blueDark, bar: colors.blue, border: colors.line };
const NEUTRAL: Omit<Tone, "icon"> = { bg: colors.greySoft, fg: colors.greyInk, bar: colors.greyBar, border: colors.line };
const GREEN: Omit<Tone, "icon"> = { bg: colors.greenSoft, fg: colors.green, bar: colors.green, border: colors.line };
/** Status colours: accepted orange, travelling and on-site work blue, waiting for parts neutral, completed green. */
export const TONE: Record<JobStatus, Tone> = {
  accepted: { ...ORANGE, icon: "flag" },
  travelling: { ...BLUE, icon: "navigate" },
  arrived: { ...BLUE, icon: "location" },
  inspecting: { ...BLUE, icon: "search" },
  repairing: { ...BLUE, icon: "construct" },
  waiting_parts: { ...NEUTRAL, icon: "cube" },
  completed: { ...GREEN, icon: "checkmark-circle" },
};
export const stepOf = (s: JobStatus) => TRACK.indexOf(s === "inspecting" || s === "repairing" || s === "waiting_parts" ? "arrived" : s);

export function JobRow({ j, onPress }: { j: RequestView; onPress: () => void }) {
  const status: JobStatus = j.jobStatus ?? "accepted";
  const tone = TONE[status];
  const step = stepOf(status);
  const label = JOB_STEPS.find((s) => s.id === status)?.label ?? "";
  const since = j.timeline.length ? j.timeline[j.timeline.length - 1].at : j.createdAt;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" android_ripple={{ color: colors.line }}
      accessibilityLabel={`${j.breakdownType}${j.isDemo ? ", demo sample" : ""}. ${label}, step ${step + 1} of ${TRACK.length}, updated ${timeAgo(since)}. Truck ${j.truck.registration}. Driver ${j.driver.name}.`}
      accessibilityHint="Opens job details"
      style={({ pressed }) => ({ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: tone.border, padding: space.md, gap: space.md, opacity: pressed ? 0.92 : 1 })}>
      <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
        <Tile icon={tone.icon} bg={tone.bg} fg={tone.fg} size={44} />
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ fontSize: font.md + 1, lineHeight: 22, fontWeight: "800", color: colors.ink }}>{j.breakdownType}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", columnGap: space.sm, rowGap: 6, flexWrap: "wrap" }}>
            {j.truck.registration ? <Plate reg={j.truck.registration} /> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
              <Ionicons name="person-outline" size={14} color={colors.muted} />
              <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted, flexShrink: 1 }}>{j.driver.name}</Text>
            </View>
            {j.isDemo && <DemoTag />}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.muted} style={{ alignSelf: "center" }} />
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", gap: 3 }}>
          {TRACK.map((s, i) => <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? tone.bar : colors.line }} />)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.sm, rowGap: 2 }}>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, fontWeight: "700", color: tone.fg, flexShrink: 1 }}>{label}</Text>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Updated {timeAgo(since)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** Accepted / Active counts shown under the Active jobs heading (replaces the separate stats strip). */
export function JobCounts({ accepted, active }: { accepted: number; active: number }) {
  const chip = (n: number, text: string, bg: string, fg: string, a11y: string) => (
    <View accessible accessibilityLabel={a11y} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={[{ fontSize: font.sm, fontWeight: "800", color: fg }, NUM]}>{n}</Text>
      <Text style={{ fontSize: font.sm - 1, fontWeight: "600", color: fg }}>{text}</Text>
    </View>
  );
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
      {/* Neutral on purpose: "Accepted" spans the orange accepted and blue travelling statuses, so a status colour here would contradict the cards. */}
      {chip(accepted, "Accepted", colors.greySoft, colors.greyInk, `${accepted} accepted, not yet on site`)}
      {chip(active, "Active", colors.greySoft, colors.greyInk, `${active} active, work on site`)}
    </View>
  );
}

// ---------- E: earnings and performance ----------
export function EarningsPanel({ earned, pending, completed, rating, ratingCount, onPress }: { earned: number; pending: number; completed: number; rating: string; ratingCount: number; onPress: () => void }) {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= STACK_AT_FONT_SCALE;
  const rated = rating !== "-";
  return (
    <Pressable onPress={onPress} accessibilityRole="button" android_ripple={{ color: colors.line }} accessibilityHint="Opens job history"
      accessibilityLabel={`Total paid earnings ${rupees(earned)}. ${pending ? `${rupees(pending)} payment not recorded yet` : "Nothing waiting to be recorded"}. ${completed} completed jobs. ${rated ? `Average rating ${rating} out of 5 from ${ratingCount} ratings` : "No ratings yet"}.`}
      style={{ flexDirection: stacked ? "column" : "row", backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
      <View style={{ flex: stacked ? undefined : 1.3, padding: space.lg, gap: 4, justifyContent: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Ionicons name="wallet" size={16} color={colors.green} />
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted, fontWeight: "600", flexShrink: 1 }}>Total paid earnings</Text>
        </View>
        <Text style={[{ fontSize: 28, lineHeight: 34, fontWeight: "800", color: colors.ink }, NUM]} adjustsFontSizeToFit numberOfLines={1}>{rupees(earned)}</Text>
        {pending > 0
          ? <Text style={[{ fontSize: font.sm - 1, lineHeight: 18, color: colors.orangeInk, fontWeight: "700" }, NUM]}>+{rupees(pending)} payment not recorded yet</Text>
          : <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Nothing payment not recorded yet</Text>}
      </View>
      <View style={{ flex: stacked ? undefined : 1, flexDirection: stacked ? "row" : "column", borderLeftWidth: stacked ? 0 : 1, borderTopWidth: stacked ? 1 : 0, borderColor: colors.line }}>
        <MiniStat icon="checkmark-circle" tint={colors.green} label="Completed jobs" value={String(completed)} />
        <View style={stacked ? { width: 1, backgroundColor: colors.line } : { height: 1, backgroundColor: colors.line }} />
        <MiniStat icon="star" tint={colors.orangeInk} label={rated ? `Rating (${ratingCount})` : "Rating"} value={rated ? `${rating} / 5` : "No ratings yet"} quiet={!rated} />
      </View>
    </Pressable>
  );
}

function MiniStat({ icon, tint, label, value, quiet }: { icon: IconName; tint: string; label: string; value: string; quiet?: boolean }) {
  return (
    <View style={{ flex: 1, paddingHorizontal: space.md, paddingVertical: space.md, justifyContent: "center", gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name={icon} size={14} color={tint} />
        <Text style={{ fontSize: font.xs, lineHeight: 16, color: colors.muted, fontWeight: "600", flexShrink: 1 }}>{label}</Text>
      </View>
      <Text style={[{ fontSize: quiet ? font.sm : font.lg + 1, lineHeight: quiet ? 19 : 24, fontWeight: quiet ? "600" : "800", color: quiet ? colors.muted : colors.ink }, NUM]}>{value}</Text>
    </View>
  );
}

// ---------- F: activity ----------
type Kind = NoticeKind | "request";
const KIND: Record<Kind, { icon: IconName; bg: string; fg: string; tag: string }> = {
  request: { icon: "alert-circle", bg: colors.orangeSoft, fg: colors.orangeInk, tag: "New request" },
  accepted: { icon: "flag", bg: colors.orangeSoft, fg: colors.orangeInk, tag: "Accepted" },
  completed: { icon: "checkmark-circle", bg: colors.greenSoft, fg: colors.green, tag: "Completed" },
  paid: { icon: "wallet", bg: colors.greenSoft, fg: colors.green, tag: "Payment" },
  account: { icon: "shield-checkmark", bg: colors.blueSoft, fg: colors.blueDark, tag: "Account" },
  info: { icon: "information-circle", bg: colors.greySoft, fg: colors.greyInk, tag: "Update" },
};
export interface ActivityItem { id: string; kind: Kind; text: string; at: string; unread: boolean; demo?: boolean }

/** Stored notices plus currently open requests, newest first. No events are created here. */
export function toActivity(notes: Notice[], feed: RequestFeed, limit = 6): ActivityItem[] {
  const fromNotes: ActivityItem[] = notes.map((n) => ({ id: n.id, kind: n.kind ?? "info", text: n.text, at: n.at, unread: !n.read }));
  const fromFeed: ActivityItem[] = feed.state === "ok" ? feed.requests.map((r) => ({ id: "req-" + r.id, kind: "request", text: `${r.breakdownType}, ${r.distanceKm === null ? "distance unknown" : `${r.distanceKm} km away`}`, at: r.createdAt, unread: false, demo: r.isDemo })) : [];
  return [...fromNotes, ...fromFeed].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  return (
    <View>
      {items.map((it, i) => {
        const k = KIND[it.kind];
        const last = i === items.length - 1;
        return (
          <View key={it.id} style={{ flexDirection: "row", gap: space.md }} accessible accessibilityLabel={`${it.unread ? "Unread. " : ""}${k.tag}${it.demo ? ", demo sample" : ""}. ${it.text}. ${timeAgo(it.at)}`}>
            <View style={{ alignItems: "center", width: 32 }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: k.bg, alignItems: "center", justifyContent: "center" }}><Ionicons name={k.icon} size={16} color={k.fg} /></View>
              {!last && <View style={{ flex: 1, width: 2, backgroundColor: colors.line, marginVertical: 4 }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : space.lg, gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6, rowGap: 2, minHeight: 32 }}>
                <Text style={{ fontSize: font.xs, lineHeight: 16, fontWeight: "800", color: k.fg }}>{k.tag}</Text>
                {it.demo && <DemoTag />}
                <Text style={{ fontSize: font.xs, lineHeight: 16, color: colors.muted }}>·  {timeAgo(it.at)}</Text>
                {it.unread && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue, marginLeft: 2 }} />}
              </View>
              <Text style={{ fontSize: font.sm + 1, lineHeight: 21, color: colors.ink, fontWeight: it.unread ? "700" : "400" }}>{it.text}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ---------- section heading ----------
export function Section({ title, meta, action, onAction, chevron = true, children }: { title: string; meta?: ReactNode; action?: string; onAction?: () => void; chevron?: boolean; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: space.sm }}>
          <Text style={{ flex: 1, fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }} accessibilityRole="header">{title}</Text>
          {action && onAction ? (
            <Pressable onPress={onAction} accessibilityRole="button" style={{ minHeight: 48, paddingLeft: space.sm, flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 1 }}>
              <Text style={{ fontSize: font.sm, lineHeight: 19, fontWeight: "700", color: colors.blue, textAlign: "right" }}>{action}</Text>
              {chevron && <Ionicons name="chevron-forward" size={16} color={colors.blue} />}
            </Pressable>
          ) : null}
        </View>
        {meta}
      </View>
      {children}
    </View>
  );
}
