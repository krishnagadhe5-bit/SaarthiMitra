import type { ReactNode } from "react";
import { Image, Text, View } from "react-native";
import { SKILLS } from "../lib/constants";
import type { Draft } from "../onboarding/Steps";
import { PhotoThumb } from "./ui";
import { colors, space } from "../theme";

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <View style={{ gap: space.sm }}>
      {rows.filter(([, v]) => v !== "" && v !== undefined && v !== null).map(([k, v]) => (
        <View key={k} style={{ gap: 4 }}><Text style={{ color: colors.muted, fontSize: 12 }}>{k}</Text>{typeof v === "string" ? <Text style={{ color: colors.ink, fontWeight: "600", fontSize: 15, lineHeight: 21 }}>{v}</Text> : v}</View>
      ))}
    </View>
  );
}
const yn = (b: boolean) => (b ? "Yes" : "No");

/** Wrapping pills for list values (vehicle types, service areas) so long lists never run off the card. */
function Pills({ items }: { items: string[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {items.map((x) => <View key={x} style={{ backgroundColor: colors.blueSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: "100%" }}><Text style={{ color: colors.blueDark, fontWeight: "600", fontSize: 14 }}>{x}</Text></View>)}
    </View>
  );
}

export function PersonalSummary({ d }: { d: Draft }) {
  const p = d.personal;
  return (
    <View style={{ gap: space.sm }}>
      {p.photo ? <Image source={{ uri: p.photo }} style={{ width: 72, height: 72, borderRadius: 36 }} accessibilityLabel="Profile photo" /> : null}
      <KV rows={[["Full name", p.fullName], ["Mobile", "+91 " + p.mobile], ["Email", p.email],["Language", p.language], ["Experience", p.experienceYears && p.experienceYears + " years"], ["About", p.bio]]} />
    </View>
  );
}
export function GarageSummary({ d }: { d: Draft }) {
  const g = d.garage;
  const type = { own: "Own garage", works_at: "Works at another garage", independent: "Independent roadside mechanic" }[g.type];
  return (
    <View style={{ gap: space.sm }}>
      <KV rows={[["Type", type], ["Garage name", g.name], ["Address", g.address], ["City / District", [g.city, g.district].filter(Boolean).join(", ")], ["State / PIN", [g.state, g.pin].filter(Boolean).join(" - ")],
        ["Map location", g.location ? `${g.location.lat.toFixed(4)}, ${g.location.lng.toFixed(4)}` : "Not set"], ["Contact", "+91 " + g.phone], ["People at the garage", g.staffCount]]} />
      {g.photos.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{g.photos.map((x, i) => <PhotoThumb key={i} uri={x} />)}</View>}
    </View>
  );
}
export function SkillsSummary({ d, detailed }: { d: Draft; detailed?: boolean }) {
  const s = d.skills;
  if (detailed) {
    const skills = s.selected.length ? (
      <View style={{ borderRadius: 10, borderWidth: 1, borderColor: colors.line }}>
        {s.selected.map((id, i) => {
          const k = SKILLS.find((x) => x.id === id);
          return (
            <View key={id} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.sm, rowGap: 2, paddingHorizontal: space.md, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Text style={{ flexShrink: 1, color: colors.ink, fontWeight: "600", fontSize: 15, lineHeight: 21 }}>{k?.label ?? id}</Text>
              {s.experience[id] ? <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21 }}>{s.experience[id]}</Text> : null}
            </View>
          );
        })}
      </View>
    ) : "";
    return <KV rows={[["Skills", skills], ["Vehicles", s.vehicleTypes.length ? <Pills items={s.vehicleTypes} /> : ""], ["Tools", s.tools], ["Roadside repair", yn(s.roadside)], ["Service vehicle", yn(s.hasServiceVehicle)]]} />;
  }
  return <KV rows={[
    ["Skills", s.selected.map((id) => { const k = SKILLS.find((x) => x.id === id)!; return s.experience[id] ? `${k.label} (${s.experience[id]})` : k.label; }).join("; ")],
    ["Vehicles", s.vehicleTypes.join(", ")], ["Tools", s.tools], ["Roadside repair", yn(s.roadside)], ["Service vehicle", yn(s.hasServiceVehicle)]]} />;
}
export function AvailabilitySummary({ d, detailed }: { d: Draft; detailed?: boolean }) {
  const a = d.availability;
  const areas = a.serviceAreas.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  return <KV rows={[["24/7 emergency", yn(a.emergency247)], ["Working days", a.emergency247 ? "All days" : a.days.join(", ")], ["Working hours", a.emergency247 ? "24 hours" : `${a.from} to ${a.to}${a.to < a.from ? " (next day)" : ""}`],
    ["Service areas", detailed && areas.length ? <Pills items={[...new Set(areas)]} /> : a.serviceAreas], ["Max travel distance", a.maxDistanceKm + " km"]]} />;
}
export function DocsSummary({ d }: { d: Draft }) {
  const x = d.documents;
  return <KV rows={[["ID type", x.idType], ["ID proof", x.idProof ? "Photo added" : "Missing"], ["Certificates", x.certificates.length ? `${x.certificates.length} photo(s) added` : "None added"]]} />;
}
