import type { ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import type { Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../mechanic/context/Auth";
import { Screen, StatusBadge } from "../../../mechanic/components/ui";
import { Logo } from "../../../mechanic/components/Brand";
import { openAppSettings } from "../../../mechanic/lib/media";
import { STATUS_LABEL } from "../../../mechanic/types";
import { colors, font, radius, space } from "../../../mechanic/theme";

type IconName = keyof typeof Ionicons.glyphMap;
const card = { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line } as const;

/**
 * Profile tab (file kept as more.tsx: a tab named "profile" would collide with the existing /profile screen).
 * Every row opens an existing screen or the Android system settings. Features that do not exist yet are not listed.
 */
export default function ProfileTab() {
  const { me, logout } = useAuth();
  const router = useRouter();
  if (!me) return null;
  const go = (href: string) => () => router.push(href as Href);
  const photo = me.personal.photo && !me.personal.photo.startsWith("sample:") ? me.personal.photo : undefined;
  const garage = me.garage.type === "independent" ? (me.garage.city ? `Independent mechanic · ${me.garage.city}` : "Independent mechanic") : me.garage.name;

  return (
    <Screen>
      {/* profile summary */}
      <Pressable onPress={go("/mechanic/profile")} accessibilityRole="button" accessibilityHint="Opens your profile details" android_ripple={{ color: colors.line }}
        accessibilityLabel={`${me.personal.fullName}, +91 ${me.mobile}${garage ? `, ${garage}` : ""}, ${STATUS_LABEL[me.status]}`}
        style={[card, { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg }]}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {photo ? <Image source={{ uri: photo }} style={{ width: 64, height: 64 }} /> : <Text style={{ color: colors.blue, fontWeight: "800", fontSize: 26 }}>{me.personal.fullName.trim()[0]?.toUpperCase() ?? "?"}</Text>}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontSize: font.lg + 1, lineHeight: 25, fontWeight: "800", color: colors.ink }}>{me.personal.fullName}</Text>
          <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted }}>+91 {me.mobile}</Text>
          {garage ? <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted }}>{garage}</Text> : null}
          <View style={{ marginTop: 2 }}><StatusBadge status={me.status} /></View>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.muted} />
      </Pressable>

      <Group title="Account">
        <Item icon="person-outline" title="Profile details" onPress={go("/mechanic/profile")} />
        <Item icon="shield-checkmark-outline" title="Verification status" onPress={go("/mechanic/status")} />
        <Item icon="trash-outline" title="Delete account" onPress={go("/mechanic/delete-account")} />
      </Group>

      <Group title="My Activity">
        <Item icon="construct-outline" title="Active jobs" onPress={go("/mechanic/jobs")} />
        <Item icon="time-outline" title="Job and payment history" onPress={go("/mechanic/history")} />
        <Item icon="notifications-outline" title="Notifications" onPress={go("/mechanic/notifications")} />
      </Group>

      <Group title="Support">
        <Item icon="help-circle-outline" title="Help and FAQs" onPress={go("/mechanic/settings?section=help")} />
      </Group>

      <Group title="Settings">
        <Item icon="options-outline" title="Notification settings" onPress={go("/mechanic/settings?section=notifications")} />
        <Item icon="location-outline" title="Location and camera permissions" onPress={openAppSettings} external />
      </Group>

      <Pressable onPress={() => { logout(); }} accessibilityRole="button" android_ripple={{ color: colors.redSoft }}
        style={[card, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, minHeight: 56, borderColor: colors.red }]}>
        <Ionicons name="log-out-outline" size={20} color={colors.red} />
        <Text style={{ fontSize: font.md, fontWeight: "800", color: colors.red }}>Log out</Text>
      </Pressable>

      <View style={{ alignItems: "center", gap: space.xs, paddingTop: space.sm }}>
        <Logo brand size={22} />
        <Text style={{ fontSize: font.sm, lineHeight: 19, color: colors.muted }}>SaarthiMitra Mechanic · v{Constants.expoConfig?.version}</Text>
      </View>
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ fontSize: font.md, lineHeight: 22, fontWeight: "800", color: colors.ink, paddingHorizontal: 2 }} accessibilityRole="header">{title}</Text>
      <View style={[card, { overflow: "hidden" }]}>{children}</View>
    </View>
  );
}

function Item({ icon, title, onPress, external }: { icon: IconName; title: string; onPress: () => void; external?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={external ? `${title}, opens phone settings` : title} android_ripple={{ color: colors.line }}
      style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 56, borderTopWidth: 1, borderTopColor: colors.line, marginTop: -1 }}>
      <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={icon} size={19} color={colors.blue} />
      </View>
      <Text style={{ flex: 1, fontSize: font.md, lineHeight: 21, fontWeight: "700", color: colors.ink }}>{title}</Text>
      <Ionicons name={external ? "open-outline" : "chevron-forward"} size={18} color={colors.muted} />
    </Pressable>
  );
}
