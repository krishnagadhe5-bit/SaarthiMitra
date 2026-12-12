import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { JOB_STEPS } from "../types";
import type { JobStatus, RequestView } from "../types";
import { formatDateTime, placeLabel, rupees, timeAgo } from "../lib/geo";
import { DemoTag, Plate, TONE, TRACK, stepOf } from "./dashboard";
import { colors, font, radius, space } from "../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const NUM = { fontVariant: ["tabular-nums" as const] };
const card = { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line } as const;
const labelOf = (s: JobStatus) => JOB_STEPS.find((x) => x.id === s)?.label ?? "";

// ---------- summary ----------
function Count({ icon, tint, value, label, a11y }: { icon: IconName; tint: string; value: number; label: string; a11y: string }) {
  return (
    <View accessible accessibilityLabel={a11y} style={{ flexBasis: "50%", flexGrow: 1, padding: space.md, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name={icon} size={15} color={tint} />
        <Text style={{ flex: 1, fontSize: font.sm - 1, lineHeight: 18, color: colors.muted, fontWeight: "600" }}>{label}</Text>
      </View>
      <Text style={[{ fontSize: 24, lineHeight: 30, fontWeight: "800", color: colors.ink }, NUM]}>{value}</Text>
    </View>
  );
}

/** Four counts: two about repair work, two about completed work. Payment is its own count, never merged with completion. */
export function JobSummary({ active, waitingParts, completed, awaitingPay }: { active: number; waitingParts: number; completed: number; awaitingPay: number }) {
  const rule = { height: 1, backgroundColor: colors.line, width: "100%" } as const;
  return (
    <View style={[card, { overflow: "hidden" }]}>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Count icon="construct" tint={colors.blue} value={active} label="Active jobs" a11y={`${active} active jobs`} />
        <Count icon="cube" tint={colors.greyInk} value={waitingParts} label="Need spare parts" a11y={`${waitingParts} jobs need a spare part`} />
      </View>
      <View style={rule} />
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Count icon="checkmark-circle" tint={colors.green} value={completed} label="Repairs completed" a11y={`${completed} repairs completed`} />
        <Count icon="wallet" tint={colors.orangeInk} value={awaitingPay} label="Payment not recorded" a11y={`${awaitingPay} completed jobs with payment not recorded yet`} />
      </View>
    </View>
  );
}

// ---------- Active / Completed switch ----------
export function Segments<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; count: number }[]; onChange: (v: T) => void }) {
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: space.md }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${o.label}, ${o.count}`} onPress={() => onChange(o.id)}
            style={{ minWidth: 150, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1.5, borderColor: on ? colors.blue : colors.border, backgroundColor: on ? colors.blue : colors.card }}>
            <Text style={{ fontSize: font.md, lineHeight: 22, fontWeight: "800", color: on ? "#fff" : colors.ink }}>{o.label}</Text>
            <View style={{ minWidth: 26, height: 24, paddingHorizontal: 7, borderRadius: radius.pill, backgroundColor: on ? "#fff" : colors.greySoft, alignItems: "center", justifyContent: "center" }}>
              <Text style={[{ fontSize: font.sm, lineHeight: 18, fontWeight: "800", color: on ? colors.blueDark : colors.greyInk }, NUM]}>{o.count}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- shared card parts ----------
function Tile({ icon, bg, fg }: { icon: IconName; bg: string; fg: string }) {
  return <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}><Ionicons name={icon} size={22} color={fg} /></View>;
}

function Chip({ bg, fg, icon, children }: { bg: string; fg: string; icon?: IconName; children: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 }}>
      {icon && <Ionicons name={icon} size={13} color={fg} />}
      <Text style={{ fontSize: font.xs + 1, lineHeight: 17, fontWeight: "700", color: fg }}>{children}</Text>
    </View>
  );
}

function Identity({ j }: { j: RequestView }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm, rowGap: 6 }}>
      {j.truck.registration ? <Plate reg={j.truck.registration} /> : null}
      {j.truck.model ? <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted }}>{j.truck.model}</Text> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
        <Ionicons name="person-outline" size={14} color={colors.muted} />
        <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted, flexShrink: 1 }}>{j.driver.name}</Text>
      </View>
    </View>
  );
}

function OpenRow({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line, minHeight: 32 }}>
      <View style={{ flex: 1 }}>{children}</View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.blue }}>Open job</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.blue} />
      </View>
    </View>
  );
}

// ---------- active job ----------
export function ActiveJobCard({ j, onPress }: { j: RequestView; onPress: () => void }) {
  const status: JobStatus = j.jobStatus ?? "accepted";
  const tone = TONE[status];
  const step = stepOf(status);
  const label = labelOf(status);
  const since = j.timeline.length ? j.timeline[j.timeline.length - 1].at : j.createdAt;
  const parts = status === "waiting_parts" || !!j.neededParts?.trim();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint="Opens job details" android_ripple={{ color: colors.line }}
      accessibilityLabel={`${j.isDemo ? "Demo sample, not a real job. " : ""}${j.breakdownType}. ${label}, step ${step + 1} of ${TRACK.length}, updated ${timeAgo(since)}. Truck ${j.truck.registration}. Driver ${j.driver.name}. ${placeLabel(j.location)}.${parts ? ` Part needed: ${j.neededParts || "not noted yet"}.` : ""}`}
      style={({ pressed }) => [card, { borderColor: tone.border, padding: space.md, gap: space.md, opacity: pressed ? 0.92 : 1 }]}>
      <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
        <Tile icon={tone.icon} bg={tone.bg} fg={tone.fg} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Chip bg={tone.bg} fg={tone.fg}>{label}</Chip>
            {j.isDemo && <DemoTag />}
          </View>
          <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }}>{j.breakdownType}</Text>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Job {j.id}</Text>
        </View>
      </View>

      <Identity j={j} />

      <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
        <Ionicons name="location-outline" size={15} color={colors.muted} style={{ marginTop: 2 }} />
        <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.muted }}>{placeLabel(j.location)}  ·  {j.distanceKm === null ? "Distance unknown" : `${j.distanceKm} km from your garage`}</Text>
      </View>

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", gap: 3 }}>
          {TRACK.map((s, i) => <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? tone.bar : colors.line }} />)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.sm }}>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, fontWeight: "700", color: tone.fg }}>Step {step + 1} of {TRACK.length}</Text>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Updated {timeAgo(since)}</Text>
        </View>
      </View>

      {parts && (
        <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start", backgroundColor: colors.greySoft, borderRadius: radius.md, padding: space.md }}>
          <Ionicons name="cube-outline" size={18} color={colors.greyInk} style={{ marginTop: 1 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: font.sm, lineHeight: 19, fontWeight: "700", color: colors.ink }}>{status === "waiting_parts" ? "Repair paused for a spare part" : "Spare part needed"}</Text>
            <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.greyInk }}>{j.neededParts ? `Part needed: ${j.neededParts}` : "No part noted yet. Add it in the job."}</Text>
          </View>
        </View>
      )}

      <OpenRow><Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>See progress, contact the driver or navigate</Text></OpenRow>
    </Pressable>
  );
}

// ---------- completed job ----------
/** Repair status and payment status are shown as two separate chips. */
export function CompletedJobCard({ j, onPress }: { j: RequestView; onPress: () => void }) {
  const paid = j.payment.status === "paid";
  const awaiting = j.payment.status === "awaiting_driver";
  const done = j.completion?.completedAt;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint="Opens the completion report" android_ripple={{ color: colors.line }}
      accessibilityLabel={`${j.isDemo ? "Demo sample, not a real job. " : ""}${j.breakdownType}. Repair completed${done ? ` ${formatDateTime(done)}` : ""}. ${j.completion ? `Amount ${rupees(j.completion.amount)}. ` : ""}${paid ? `Payment received${j.payment.rating ? `, rated ${j.payment.rating} out of 5` : ""}` : awaiting ? "Payment not recorded yet" : ""}. Truck ${j.truck.registration}. Driver ${j.driver.name}.`}
      style={({ pressed }) => [card, { padding: space.md, gap: space.md, opacity: pressed ? 0.92 : 1 }]}>
      <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
        <Tile icon="checkmark-circle" bg={colors.greenSoft} fg={colors.green} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Chip bg={colors.greenSoft} fg={colors.green} icon="construct">Repair completed</Chip>
            {paid && <Chip bg={colors.greenSoft} fg={colors.green} icon="wallet">Payment received</Chip>}
            {awaiting && <Chip bg={colors.orangeSoft} fg={colors.orangeInk} icon="time-outline">Payment not recorded yet</Chip>}
            {j.isDemo && <DemoTag />}
          </View>
          <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }}>{j.breakdownType}</Text>
          <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Job {j.id}{done ? `  ·  Completed ${formatDateTime(done)}` : ""}</Text>
        </View>
      </View>

      <Identity j={j} />

      <OpenRow>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.md, rowGap: 2 }}>
          {j.completion && <Text style={[{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }, NUM]}>{rupees(j.completion.amount)}</Text>}
          {paid && j.payment.rating ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Ionicons name="star" size={14} color={colors.orangeInk} />
              <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.ink }}>{j.payment.rating}/5</Text>
            </View>
          ) : null}
        </View>
      </OpenRow>
    </Pressable>
  );
}

// ---------- loading ----------
export function JobsSkeleton() {
  const block = (h: number, w: number | `${number}%` = "100%") => <View style={{ height: h, width: w, borderRadius: radius.sm, backgroundColor: colors.greySoft }} />;
  return (
    <View style={{ gap: space.md }} accessible accessibilityLabel="Loading jobs">
      <View style={[card, { height: 150 }]} />
      <View style={{ height: 52, borderRadius: radius.pill, backgroundColor: colors.greySoft }} />
      {[0, 1].map((i) => (
        <View key={i} style={[card, { padding: space.md, gap: space.md }]}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.greySoft }} />
            <View style={{ flex: 1, gap: space.sm }}>{block(14, "40%")}{block(18, "70%")}</View>
          </View>
          {block(12, "80%")}{block(6)}
        </View>
      ))}
    </View>
  );
}
