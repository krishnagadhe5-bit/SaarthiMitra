/**
 * Push notification architecture (not yet wired to a backend).
 *
 * Flow when the backend exists:
 *  1. The mechanic enables "App notifications" in Settings -> registerForPush() asks permission
 *     (only then) and returns an Expo push token.
 *  2. The app POSTs that token to the backend, linked to the signed-in mechanic.
 *  3. When a driver raises an SOS, the backend picks eligible approved mechanics and sends
 *     a push through Expo's push service (or FCM) with data { type: "sos", requestId }.
 *  4. Tapping the notification opens /request/<requestId> (see handleNotificationTap).
 *
 * Expo Go on Android cannot receive remote pushes (SDK 53+), and a real projectId is needed,
 * so everything here degrades to a clear message in Expo Go. It works in a development / EAS build.
 */
import Constants from "expo-constants";
import { Platform } from "react-native";

export type PushResult = { ok: true; token: string } | { ok: false; reason: string };

export async function registerForPush(): Promise<PushResult> {
  try {
    if (Constants.executionEnvironment === "storeClient") {
      return { ok: false, reason: "Push notifications need the installed app (APK). They are not available inside Expo Go." };
    }
    const Notifications = await import("expo-notifications");
    const Device = await import("expo-device");
    if (!Device.isDevice) return { ok: false, reason: "Push notifications only work on a real phone." };
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("sos", { name: "Emergency requests", importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 400, 200, 400] });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== "granted") return { ok: false, reason: "Notification permission was denied. You can allow it in phone Settings." };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) return { ok: false, reason: "Notifications are set up, but the EAS project is not linked yet (run `eas init`)." };
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    // TODO(backend): await fetch(`${API}/mechanics/me/push-token`, { method: "POST", body: JSON.stringify({ token }) })
    return { ok: true, token };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

/** Where a tapped notification should take the mechanic. */
export function handleNotificationTap(data: { type?: string; requestId?: string } | undefined): string | null {
  if (data?.type === "sos" && data.requestId) return `/mechanic/request/${data.requestId}`;
  return null;
}
