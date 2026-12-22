import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { RequestView } from "../types";
import { kmLabel, placeLabel, timeAgo } from "../lib/geo";
import { callNumber } from "../lib/media";
import { Badge, PhotoGallery, Stack } from "./ui";
import { colors, font, space } from "../theme";

export const DemoBadge = ({ r }: { r: { isDemo: boolean } }) => (r.isDemo ? <Badge tone="orange">DEMO - sample, not a real request</Badge> : null);

export function PaymentBadge({ r }: { r: RequestView }) {
  if (r.payment.status === "paid") return <Badge tone="green">Payment received</Badge>;
  if (r.payment.status === "awaiting_driver") return <Badge tone="orange">Payment not recorded yet</Badge>;
  return null;
}

export function Meta({ icon, children }: { icon: keyof typeof Ionicons.glyphMap; children: ReactNode }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Ionicons name={icon} size={15} color={colors.muted} /><Text style={{ color: colors.muted, fontSize: font.sm, flexShrink: 1 }}>{children}</Text></View>;
}

export function RequestSummary({ r, full, actions }: { r: RequestView; full?: boolean; actions?: ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: font.xs + 1, color: colors.muted, fontWeight: "600" }}>Request {r.id}</Text>
        <Text style={{ fontSize: font.lg + 1, fontWeight: "800", color: colors.ink }}>{r.breakdownType}</Text>
        <DemoBadge r={r} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: 4 }}>
        <Meta icon="person-outline">{r.driver.name}</Meta>
        {r.truck.registration ? <Meta icon="bus-outline">{r.truck.registration}</Meta> : null}
        <Meta icon="navigate-outline">{r.distanceKm === null ? kmLabel(null) : `${kmLabel(r.distanceKm)} away`}</Meta>
        <Meta icon="time-outline">{timeAgo(r.createdAt)}</Meta>
      </View>
      <Meta icon="location-outline">{placeLabel(r.location)}</Meta>
      <Text style={{ color: colors.ink, fontSize: font.md, lineHeight: 22 }}>{full || r.description.length < 110 ? r.description : r.description.slice(0, 110) + "..."}</Text>
      <PhotoGallery uris={r.photos} />
      {actions}
    </Stack>
  );
}

/** Tap-to-call driver using the phone dialer. The number is shared only once the mechanic has taken the job. */
export function ContactRow({ r }: { r: RequestView }) {
  if (!r.driver.phone) {
    return (
      <View style={{ gap: 4 }}>
        <Text style={{ fontWeight: "600", color: colors.ink }}>{r.driver.name}</Text>
        <Text style={{ color: colors.muted }}>Name, phone number and exact place are shown after you accept</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: "600", color: colors.ink }}>{r.driver.name}</Text>
      <Pressable onPress={() => callNumber(r.driver.phone)} accessibilityRole="link" accessibilityLabel={`Call ${r.driver.name}`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Ionicons name="call" size={15} color={colors.blue} /><Text style={{ color: colors.blue, fontWeight: "700" }}>{r.driver.phone}</Text>
      </Pressable>
    </View>
  );
}

export function KV({ label, children }: { label: string; children: ReactNode }) {
  return <View style={{ gap: 2 }}><Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>{typeof children === "string" ? <Text style={{ color: colors.ink, fontWeight: "600", fontSize: 15 }}>{children}</Text> : children}</View>;
}
