import { useEffect } from "react";
import { Stack, useRouter, useSegments } from "expo-router";
import type { Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, useAuth } from "../../mechanic/context/Auth";
import { ToastProvider } from "../../mechanic/context/Toast";
import { listenForMechanicPush } from "../../mechanic/lib/push";
import { useOnlinePosition } from "../../mechanic/components/useOnlinePosition";
import { colors } from "../../mechanic/theme";

/**
 * Role/status gate (client side; the backend must enforce the same rules):
 *  - signed out            -> welcome / login / register only
 *  - profile incomplete    -> registration only
 *  - submitted, unapproved -> verification status, profile, settings (no live work)
 *  - approved              -> everything
 */
function Gate() {
  const { me, loading } = useAuth();
  const segments: string[] = useSegments();
  const router = useRouter();
  // This layout is mounted under /mechanic, so segments[0] is "mechanic" and segments[1] is the screen.
  const top = (segments[1] as string | undefined) ?? "";

  useEffect(() => {
    if (loading) return;
    const go = (href: string) => router.replace(href as Href);
    if (!me) { if (!["welcome", "login", "register"].includes(top)) go("/mechanic/login"); return; }
    if (me.status === "profile_incomplete") { if (top !== "register") go("/mechanic/register"); return; }
    if (me.status !== "approved") { if (!["status", "profile", "settings", "register"].includes(top)) go("/mechanic/status"); return; }
    if (["", "welcome", "login", "register", "status"].includes(top) && top !== "status") go("/mechanic/(app)");
  }, [me, loading, top, router]);

  useOnlinePosition(me?.status === "approved" && !!me.availability.available);

  // A tapped notification opens the request or job it is about (approved mechanics only: others are kept on their status page).
  const approved = me?.status === "approved";
  useEffect(() => {
    if (!approved) return;
    return listenForMechanicPush((href) => router.push(href as Href));
  }, [approved, router]);
  return null;
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <ToastProvider>
        <StatusBar style="light" />
        <Gate />
        <Stack screenOptions={{ headerStyle: { backgroundColor: colors.blue }, headerTintColor: "#fff", headerTitleStyle: { fontWeight: "700" }, animation: "slide_from_right", contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="register" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="(app)" options={{ headerShown: false }} />
          {/* Opened from the dashboard header icon and View requests button. Lives here, not in the tabs:
              Expo Router 58 redirects a hidden (href: null) tab back to the first tab as soon as it is focused. */}
          <Stack.Screen name="requests" options={{ title: "New Requests" }} />
          <Stack.Screen name="request/[id]" options={{ title: "Request details" }} />
          <Stack.Screen name="job/[id]" options={{ title: "Job" }} />
          <Stack.Screen name="history" options={{ title: "Job History" }} />
          <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
          <Stack.Screen name="profile" options={{ title: "My Profile" }} />
          <Stack.Screen name="settings" options={{ title: "Settings" }} />
          <Stack.Screen name="delete-account" options={{ title: "Delete account" }} />
          <Stack.Screen name="status" options={{ title: "Verification status", headerBackVisible: false }} />
        </Stack>
      </ToastProvider>
    </AuthProvider>
  );
}
