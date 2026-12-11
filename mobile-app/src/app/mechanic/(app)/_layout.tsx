import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import type { ColorValue } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../../mechanic/context/Auth";
import * as api from "../../../mechanic/lib/api";
import { colors } from "../../../mechanic/theme";

type Icon = keyof typeof Ionicons.glyphMap;
/**
 * Material 3 navigation bar item: filled icon inside an active-indicator pill when selected.
 * The badge is drawn here (not via tabBarBadge) so it sits on the icon's top-right corner, not the pill's edge.
 */
const tab = (focused: Icon, idle: Icon, badge = 0) => function TabIcon({ color, focused: f }: { color: ColorValue; focused: boolean }) { return (
  <View style={{ width: 64, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: f ? colors.blueSoft : "transparent" }}>
    <Ionicons name={f ? focused : idle} size={24} color={color as string} />
    {badge > 0 && (
      <View importantForAccessibility="no-hide-descendants" style={{ position: "absolute", top: -3, left: 38, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.orange, borderWidth: 1.5, borderColor: "#fff", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 10, lineHeight: 13, fontWeight: "800", color: colors.ink }}>{badge > 99 ? "99+" : badge}</Text>
      </View>
    )}
  </View>
); };
const label = (text: string) => function TabLabel({ color, focused }: { color: ColorValue; focused: boolean }) { return (
  <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, marginTop: 4, color: color as string, fontWeight: focused ? "800" : "600" }}>{text}</Text>
); };

export default function TabsLayout() {
  const { me } = useAuth();
  const insets = useSafeAreaInsets();
  const [counts, setCounts] = useState({ req: 0, jobs: 0 });
  const approved = me?.status === "approved";
  const available = me?.availability.available;

  const fetchCounts = useCallback(async () => {
    if (!approved) return null;
    try { const [r, j] = await Promise.all([api.listOpenRequests(), api.listJobs("active")]); return { req: r.requests.length, jobs: j.length }; } catch { return null; /* badge only */ }
  }, [approved]);
  const load = useCallback(async () => { const c = await fetchCounts(); if (c) setCounts(c); }, [fetchCounts]);
  // Refresh when approval or availability changes, then every 15 seconds.
  useEffect(() => {
    let live = true;
    const run = async () => { const c = await fetchCounts(); if (live && c) setCounts(c); };
    run();
    const t = setInterval(run, 15000);
    return () => { live = false; clearInterval(t); };
  }, [fetchCounts, available]);

  return (
    <Tabs screenListeners={{ state: () => { load(); } }} screenOptions={{
      headerStyle: { backgroundColor: colors.blue }, headerTintColor: "#fff", headerTitleStyle: { fontWeight: "700" },
      headerRight: () => approved ? (
        <View style={{ marginRight: 14, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: available ? colors.greenSoft : colors.greySoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: available ? colors.green : "#3E4C59" }} />
          <Text style={{ fontWeight: "700", fontSize: 12, color: available ? colors.green : "#3E4C59" }}>{available ? "Available" : "Off duty"}</Text>
        </View>
      ) : null,
      tabBarActiveTintColor: colors.blueDark, tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { height: 68 + insets.bottom, paddingBottom: insets.bottom + 8, paddingTop: 8, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: colors.line, elevation: 8 },
      tabBarItemStyle: { minHeight: 56, paddingVertical: 2 },
      sceneStyle: { backgroundColor: colors.bg },
    }}>
      <Tabs.Screen name="index" options={{ title: "Dashboard", headerShown: false, tabBarLabel: label("Home"), tabBarAccessibilityLabel: "Home", tabBarIcon: tab("home", "home-outline") }} />
      <Tabs.Screen name="jobs" options={{ title: "My Active Jobs", tabBarLabel: label("Jobs"), tabBarAccessibilityLabel: counts.jobs ? `Jobs, ${counts.jobs} active` : "Jobs", tabBarIcon: tab("construct", "construct-outline", counts.jobs) }} />
      <Tabs.Screen name="parts" options={{ title: "Spare Parts", tabBarLabel: label("Parts"), tabBarAccessibilityLabel: "Parts", tabBarIcon: tab("cube", "cube-outline") }} />
      <Tabs.Screen name="more" options={{ title: "Profile", tabBarLabel: label("Profile"), tabBarAccessibilityLabel: "Profile", tabBarIcon: tab("person-circle", "person-circle-outline") }} />
    </Tabs>
  );
}
