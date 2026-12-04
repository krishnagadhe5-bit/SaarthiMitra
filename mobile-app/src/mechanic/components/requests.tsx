import type { ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { RequestView } from "../types";
import { timeAgo } from "../lib/geo";
import { Button, PhotoGallery } from "./ui";
import { DemoTag, LivePulse, Plate } from "./dashboard";
import { colors, elevated, font, radius, space } from "../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const NUM = { fontVariant: ["tabular-nums" as const] };
const STACK_AT_FONT_SCALE = 1.3;
const EXCERPT = 110; // same excerpt length as the previous list card

/** Count and sort order above the list. */
export function FeedSummary({ count, maxKm }: { count: number; maxKm: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }} accessible
      accessibilityLabel={`${count} ${count === 1 ? "request" : "requests"} within ${maxKm} kilometres, nearest first.`}>
      <LivePulse color={colors.orange} size={8} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: font.md + 1, lineHeight: 22, fontWeight: "800", color: colors.ink }}>
          {count} {count === 1 ? "request" : "requests"} within {maxKm} km
        </Text>
        <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Nearest first. Pull down to refresh.</Text>
      </View>
    </View>
  );
}

/** The Tyre Burst scope note, kept as a quiet inline line rather than a banner. */
export function TyreBurstNote() {
  return (
    <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start", backgroundColor: colors.blueSoft, borderRadius: radius.md, padding: space.md }}>
      <Ionicons name="information-circle" size={18} color={colors.blueDark} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: font.sm - 1, lineHeight: 19, color: colors.blueDark }}>
        Tyre burst calls are handled by the separate Tyre Burst service and do not appear here.
      </Text>
    </View>
  );
}

function MetaLine({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
      <Ionicons name={icon} size={15} color={colors.muted} style={{ marginTop: 2 }} />
      <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.muted }}>{children}</Text>
    </View>
  );
}

/** Distance block: the number decides the job, so it leads the card. */
function Distance({ km, nearest }: { km: number; nearest: boolean }) {
  return (
    <View style={{ minWidth: 72, paddingVertical: space.sm, paddingHorizontal: space.sm, borderRadius: radius.md, alignItems: "center", backgroundColor: nearest ? colors.orangeSoft : colors.greySoft }}>
      <Text style={[{ fontSize: 22, lineHeight: 26, fontWeight: "800", color: colors.ink }, NUM]}>{km}</Text>
      <Text style={{ fontSize: font.xs, lineHeight: 15, fontWeight: "700", color: nearest ? colors.orangeInk : colors.greyInk }}>km away</Text>
    </View>
  );
}

export function RequestListCard({ r, nearest, accepting, locked, onView, onAccept }: {
  r: RequestView; nearest: boolean; accepting: boolean; locked: boolean; onView: () => void; onAccept: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const stackActions = fontScale >= STACK_AT_FONT_SCALE;
  const excerpt = r.description.length < EXCERPT ? r.description : r.description.slice(0, EXCERPT) + "...";
  return (
    <View style={[{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: nearest ? colors.orangeLine : colors.line, padding: space.md, gap: space.md }, nearest && elevated]}>
      <View accessible style={{ gap: space.md }}
        accessibilityLabel={`${r.isDemo ? "Demo sample, not a real request. " : ""}${nearest ? "Nearest. " : ""}${r.breakdownType}, ${r.distanceKm} kilometres away, ${timeAgo(r.createdAt)}. Driver ${r.driver.name}. Truck ${r.truck.registration}. ${r.location.address}. ${excerpt}`}>
        <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
          <Distance km={r.distanceKm} nearest={nearest} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 4 }}>
              {nearest && (
                <View style={{ backgroundColor: colors.orange, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1 }}>
                  <Text style={{ fontSize: font.xs - 1, fontWeight: "800", color: colors.ink }}>NEAREST</Text>
                </View>
              )}
              {r.isDemo && <DemoTag />}
            </View>
            <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }}>{r.breakdownType}</Text>
            <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>{timeAgo(r.createdAt)}  ·  Request {r.id}</Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm, rowGap: 6 }}>
          <Plate reg={r.truck.registration} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
            <Ionicons name="person-outline" size={14} color={colors.muted} />
            <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted, flexShrink: 1 }}>{r.driver.name}</Text>
          </View>
        </View>

        <MetaLine icon="location-outline">{r.location.address}</MetaLine>
        <Text style={{ fontSize: font.md - 1, lineHeight: 22, color: colors.ink }}>{excerpt}</Text>
      </View>

      <PhotoGallery uris={r.photos} />

      <View style={{ flexDirection: stackActions ? "column" : "row", gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button title="View details" variant="ghost" onPress={onView} />
        <Button title="Accept request" variant="cta" loading={accepting} disabled={locked && !accepting} onPress={onAccept} />
      </View>
    </View>
  );
}

/** Placeholder cards while the first load is in flight. */
export function RequestSkeleton() {
  const block = (h: number, w: number | `${number}%` = "100%") => <View style={{ height: h, width: w, borderRadius: radius.sm, backgroundColor: colors.greySoft }} />;
  return (
    <View style={{ gap: space.md }} accessible accessibilityLabel="Loading requests">
      {[0, 1].map((i) => (
        <View key={i} style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md, gap: space.md }}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ width: 72, height: 56, borderRadius: radius.md, backgroundColor: colors.greySoft }} />
            <View style={{ flex: 1, gap: space.sm }}>{block(18, "70%")}{block(12, "45%")}</View>
          </View>
          {block(12)}{block(12, "85%")}
          <View style={{ flexDirection: "row", gap: space.sm }}><View style={{ flex: 1, height: 48, borderRadius: radius.md, backgroundColor: colors.greySoft }} /><View style={{ flex: 1, height: 48, borderRadius: radius.md, backgroundColor: colors.greySoft }} /></View>
        </View>
      ))}
    </View>
  );
}

/** Off-duty, locked and empty states share one shape. */
export function FeedState({ icon, tone, title, children, action }: { icon: IconName | "pulse"; tone: "grey" | "blue"; title: string; children: string; action?: ReactNode }) {
  const bg = tone === "blue" ? colors.blueSoft : colors.greySoft;
  const fg = tone === "blue" ? colors.blue : colors.greyInk;
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.lg }}>
      <View style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
          {icon === "pulse" ? <LivePulse color={fg} size={9} /> : <Ionicons name={icon} size={22} color={fg} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }} accessibilityRole="header">{title}</Text>
          <Text style={{ fontSize: font.sm, lineHeight: 20, color: colors.muted }}>{children}</Text>
        </View>
      </View>
      {action}
    </View>
  );
}
