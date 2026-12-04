import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ShopView } from "../types";
import { Button } from "./ui";
import { DemoTag } from "./dashboard";
import { colors, font, radius, space } from "../theme";

const NUM = { fontVariant: ["tabular-nums" as const] };
const STACK_AT_FONT_SCALE = 1.3;
const card = { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line } as const;

/** What the directory is, and what it is not. Replaces the old banner with the same facts. */
export function DirectoryIntro() {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: font.lg + 1, lineHeight: 26, fontWeight: "800", color: colors.ink }} accessibilityRole="header">Find spare parts nearby</Text>
      <Text style={{ fontSize: font.sm, lineHeight: 20, color: colors.muted }}>
        Search for a part to see shops that list it. Call the shop to confirm stock and price. Ordering and payment happen outside the app.
      </Text>
    </View>
  );
}

export function PartSearch({ value, onChange, onSubmit, onClear }: { value: string; onChange: (v: string) => void; onSubmit: () => void; onClear: () => void }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ flexDirection: "row", gap: space.sm }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", minHeight: 52, borderWidth: 1.5, borderColor: focus ? colors.blue : colors.border, borderRadius: radius.md, backgroundColor: colors.card, paddingLeft: space.md }}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput accessibilityLabel="Search for a spare part" placeholder="Part name, e.g. clutch plate" placeholderTextColor="#6B7A88"
          value={value} onChangeText={onChange} returnKeyType="search" onSubmitEditing={onSubmit} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          autoCorrect={false} autoCapitalize="none"
          style={{ flex: 1, minHeight: 50, paddingHorizontal: space.sm, fontSize: font.md, color: colors.ink }} />
        {value.length > 0 && (
          <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel="Clear search" style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="close-circle" size={20} color={colors.muted} />
          </Pressable>
        )}
      </View>
      <Pressable onPress={onSubmit} accessibilityRole="button" accessibilityLabel="Search" android_ripple={{ color: "rgba(255,255,255,.2)" }}
        style={{ width: 52, minHeight: 52, borderRadius: radius.md, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="search" size={22} color="#fff" />
      </Pressable>
    </View>
  );
}

/** Shortcut searches. These are search terms, not part categories. */
export function QuickParts({ options, active, onPick }: { options: string[]; active: string; onPick: (p: string) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ fontSize: font.sm - 1, lineHeight: 18, fontWeight: "700", color: colors.muted }}>Common parts</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((p) => {
          const on = active === p;
          return (
            <Pressable key={p} onPress={() => onPick(p)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Search ${p}`}
              style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: on ? colors.blue : colors.border, backgroundColor: on ? colors.blue : colors.card }}>
              {on && <Ionicons name="checkmark" size={14} color="#fff" />}
              <Text style={{ fontSize: font.sm, fontWeight: "600", color: on ? "#fff" : colors.ink }}>{p}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Shown when the search term came from a job's "Find shops" button. */
export function FromJobNote({ part, onClear }: { part: string; onClear: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: colors.blueSoft, borderRadius: radius.md, paddingLeft: space.md }}>
      <Ionicons name="construct" size={16} color={colors.blueDark} />
      <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 19, color: colors.blueDark, paddingVertical: space.sm }}>
        Part noted on your job: <Text style={{ fontWeight: "800" }}>{part}</Text>
      </Text>
      <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel="Show all shops instead" style={{ minHeight: 48, paddingHorizontal: space.md, justifyContent: "center" }}>
        <Text style={{ fontSize: font.sm, fontWeight: "700", color: colors.blue }}>Show all</Text>
      </Pressable>
    </View>
  );
}

export function ResultsHeader({ count, term, demo }: { count: number; term: string; demo: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: font.md + 1, lineHeight: 22, fontWeight: "800", color: colors.ink }}>
        {count} {count === 1 ? "shop" : "shops"}{term ? ` listing "${term}"` : " in the directory"}
      </Text>
      <Text style={{ fontSize: font.sm - 1, lineHeight: 18, color: colors.muted }}>Nearest first</Text>
      {demo && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
          <DemoTag />
          <Text style={{ flex: 1, fontSize: font.sm - 1, lineHeight: 18, color: colors.orangeInk }}>Sample shops for trying the app. These are not real businesses.</Text>
        </View>
      )}
    </View>
  );
}

function Distance({ km }: { km: number }) {
  return (
    <View style={{ minWidth: 72, paddingVertical: space.sm, paddingHorizontal: space.sm, borderRadius: radius.md, alignItems: "center", backgroundColor: colors.blueSoft }}>
      <Text style={[{ fontSize: 20, lineHeight: 24, fontWeight: "800", color: colors.ink }, NUM]}>{km}</Text>
      <Text style={{ fontSize: font.xs, lineHeight: 15, fontWeight: "700", color: colors.blueDark }}>km away</Text>
    </View>
  );
}

/** Same match rule as before: a listed part is highlighted when it contains the search term. */
const matches = (part: string, term: string) => !!term && part.includes(term.toLowerCase());

export function ShopCard({ s, term, onCall, onWhatsApp, onDirections }: { s: ShopView; term: string; onCall: () => void; onWhatsApp: () => void; onDirections: () => void }) {
  const { fontScale } = useWindowDimensions();
  const stack = fontScale >= STACK_AT_FONT_SCALE;
  const parts = [...s.parts].sort((a, b) => Number(matches(b, term)) - Number(matches(a, term)));
  const hit = parts.filter((p) => matches(p, term));
  return (
    <View style={[card, { padding: space.md, gap: space.md }]}>
      <View accessible style={{ gap: space.md }}
        accessibilityLabel={`${s.isSample ? "Demo sample shop, not a real business. " : ""}${s.name}, ${s.distanceKm} kilometres away. ${s.address}. Hours ${s.hours}. ${hit.length ? `Lists ${hit.join(", ")}. ` : ""}Listed parts: ${s.parts.join(", ")}.`}>
        <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
          <Distance km={s.distanceKm} />
          <View style={{ flex: 1, gap: 4 }}>
            {s.isSample && <DemoTag />}
            <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink }}>{s.name}</Text>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
              <Ionicons name="location-outline" size={15} color={colors.muted} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.muted }}>{s.address}</Text>
            </View>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
              <Ionicons name="time-outline" size={15} color={colors.muted} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, fontSize: font.sm, lineHeight: 20, color: colors.muted }}>Hours: {s.hours}</Text>
            </View>
          </View>
        </View>

        <View style={{ gap: space.sm }}>
          <Text style={{ fontSize: font.xs + 1, lineHeight: 17, fontWeight: "700", color: colors.muted }}>Parts this shop lists</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {parts.map((p) => {
              const on = matches(p, term);
              return (
                <View key={p} style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: on ? colors.greenSoft : colors.greySoft }}>
                  {on && <Ionicons name="checkmark" size={13} color={colors.green} />}
                  <Text style={{ fontSize: font.xs + 1, lineHeight: 17, fontWeight: on ? "800" : "600", color: on ? colors.green : colors.greyInk }}>{p}</Text>
                </View>
              );
            })}
          </View>
        </View>
      </View>

      <View style={{ gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button title={`Call ${s.phone}`} icon="call" variant="cta" onPress={onCall} />
        <View style={{ flexDirection: stack ? "column" : "row", gap: space.sm }}>
          <Button title="WhatsApp" icon="logo-whatsapp" variant="ghost" onPress={onWhatsApp} />
          <Button title="Directions" icon="navigate" variant="ghost" onPress={onDirections} />
        </View>
      </View>
    </View>
  );
}

export function ShopsSkeleton() {
  const block = (h: number, w: number | `${number}%` = "100%") => <View style={{ height: h, width: w, borderRadius: radius.sm, backgroundColor: colors.greySoft }} />;
  return (
    <View style={{ gap: space.md }} accessible accessibilityLabel="Loading shops">
      {[0, 1].map((i) => (
        <View key={i} style={[card, { padding: space.md, gap: space.md }]}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ width: 72, height: 52, borderRadius: radius.md, backgroundColor: colors.greySoft }} />
            <View style={{ flex: 1, gap: space.sm }}>{block(18, "65%")}{block(12, "85%")}{block(12, "50%")}</View>
          </View>
          <View style={{ flexDirection: "row", gap: 6 }}>{block(22, "25%")}{block(22, "30%")}{block(22, "20%")}</View>
          <View style={{ height: 52, borderRadius: radius.md, backgroundColor: colors.greySoft }} />
        </View>
      ))}
    </View>
  );
}

export function ShopsEmpty({ title, children, action }: { title: string; children: string; action?: ReactNode }) {
  return (
    <View style={[card, { borderStyle: "dashed", padding: space.lg, gap: space.md, alignItems: "center" }]}>
      <Ionicons name="storefront-outline" size={36} color={colors.blue} />
      <Text style={{ fontSize: font.lg, lineHeight: 24, fontWeight: "800", color: colors.ink, textAlign: "center" }}>{title}</Text>
      <Text style={{ fontSize: font.sm, lineHeight: 20, color: colors.muted, textAlign: "center" }}>{children}</Text>
      {action}
    </View>
  );
}
