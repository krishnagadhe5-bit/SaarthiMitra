/**
 * Push notifications for both apps (truck driver and mechanic), through Firebase Cloud Messaging.
 *
 * How it fits together:
 *  1. After sign-in the app asks Android for this phone's FCM token and sends it to the SaarthiMitra
 *     backend (`/push/register`), linked to the signed-in account.
 *  2. The backend sends every notification through the Firebase Admin SDK. The app never holds a
 *     Firebase key: `google-services.json` only identifies the app to Firebase.
 *  3. Android shows the notification. Tapping it opens the request it is about.
 *
 * Where it works: an installed Android build (APK / AAB) that was built with `google-services.json`.
 * It does not work in Expo Go, in a browser, or in local mode (no backend); each of those gets a
 * clear reason instead of a fake success.
 *
 * One phone has one token, so it receives notifications for the account that signed in last.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { LOCAL_MODE } from "../driver/local/config";

export type PushRole = "driver" | "mechanic";
export type PushResult = { ok: true } | { ok: false; reason: string };
/** What the backend puts in every notification's data. */
export interface PushData { type?: string; requestId?: string; role?: string }

/** Sends the token to the backend for the signed-in account. Resolves to whether the backend can send pushes. */
export type RegisterCall = (token: string, platform: "android" | "ios") => Promise<{ pushEnabled: boolean }>;
export type UnregisterCall = (token: string) => Promise<unknown>;

/** Android notification channels. The backend names one of these in each message. */
const CHANNELS = { sos: "sos", updates: "updates" } as const;
const savedKey = (role: PushRole) => `sm_push_token_${role}`;

/** Why push cannot work here, or null when it can. */
function unavailableReason(): string | null {
  if (Platform.OS === "web") return "Push notifications work in the installed Android app, not in a browser.";
  if (LOCAL_MODE) return "Push notifications need the SaarthiMitra server. This build keeps its data on the phone only.";
  if (Constants.executionEnvironment === "storeClient") return "Push notifications need the installed app (APK). They are not available inside Expo Go.";
  return null;
}
export const pushSupported = () => unavailableReason() === null;

// expo-notifications is loaded only where it can work: importing it inside Expo Go logs an error.
const load = () => import("expo-notifications");

let prepared = false;
/** Foreground behaviour and Android channels. Safe to call often. */
async function prepare() {
  if (prepared) return;
  const Notifications = await load();
  Notifications.setNotificationHandler({
    // Also show notifications that arrive while the app is open.
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNELS.sos, {
      name: "Emergency requests", importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 400, 200, 400], sound: "default",
    });
    await Notifications.setNotificationChannelAsync(CHANNELS.updates, {
      name: "Request updates", importance: Notifications.AndroidImportance.HIGH, sound: "default",
    });
  }
  prepared = true;
}

/**
 * Registers this phone for the signed-in account.
 * `ask: false` never shows the permission dialog: it registers only if notifications are already allowed.
 */
export async function enablePush(role: PushRole, register: RegisterCall, opts: { ask: boolean }): Promise<PushResult> {
  const why = unavailableReason();
  if (why) return { ok: false, reason: why };
  try {
    const Device = await import("expo-device");
    if (!Device.isDevice) return { ok: false, reason: "Push notifications only work on a real phone." };
    const Notifications = await load();
    await prepare(); // Android 13+ shows the permission dialog only once a channel exists
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted" && opts.ask) ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== "granted") return { ok: false, reason: "Notifications are not allowed for SaarthiMitra. You can allow them in the phone's Settings." };

    let token: string;
    try {
      token = String((await Notifications.getDevicePushTokenAsync()).data);
    } catch {
      // The build has no google-services.json, or Google Play services could not be reached.
      return { ok: false, reason: "This phone could not register for notifications. Check the internet connection, or install the latest SaarthiMitra app." };
    }
    const platform = Platform.OS === "ios" ? "ios" : "android";
    const { pushEnabled } = await register(token, platform);
    await AsyncStorage.setItem(savedKey(role), token);
    if (!pushEnabled) return { ok: false, reason: "Notifications are switched on for this phone, but the SaarthiMitra server is not sending them yet." };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: (e as Error).message || "Notifications could not be switched on." };
  }
}

/** Stops this phone receiving the account's notifications. Call before signing out (the call needs the session). */
export async function disablePush(role: PushRole, unregister: UnregisterCall): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(savedKey(role));
    if (!token) return;
    await AsyncStorage.removeItem(savedKey(role));
    await unregister(token);
  } catch {
    /* signing out must not fail because of this; the backend also skips phones whose session ended */
  }
}

/**
 * Keeps the backend up to date when Android replaces the token, and reports notification taps.
 * Also reports the tap that opened the app, once. Returns the function that stops listening.
 */
export function listenForPush(role: PushRole, register: RegisterCall, onTap: (data: PushData) => void): () => void {
  if (!pushSupported()) return () => undefined;
  let stopped = false;
  const subs: { remove: () => void }[] = [];
  (async () => {
    try {
      const Notifications = await load();
      await prepare();
      if (stopped) return;
      subs.push(Notifications.addPushTokenListener(async (t) => {
        // Only a phone that already registered follows the token; it must not sign anyone up silently.
        if (!(await AsyncStorage.getItem(savedKey(role)))) return;
        try {
          await register(String(t.data), Platform.OS === "ios" ? "ios" : "android");
          await AsyncStorage.setItem(savedKey(role), String(t.data));
        } catch { /* sent again the next time the app starts */ }
      }));
      // The tap that opened the app can arrive both as an event and as the "last response": act on it once.
      const handled = new Set<string>();
      const tapped = (id: string, content: { data?: Record<string, unknown> | null }) => {
        if (handled.has(id)) return false;
        const d = content.data ?? {};
        // On a phone used for both apps, a notification for the other app is left for that app.
        if (typeof d.role === "string" && d.role !== role) return false;
        handled.add(id);
        onTap({ type: typeof d.type === "string" ? d.type : undefined, requestId: typeof d.requestId === "string" ? d.requestId : undefined });
        return true;
      };
      subs.push(Notifications.addNotificationResponseReceivedListener((r) => tapped(r.notification.request.identifier, r.notification.request.content)));
      const last = await Notifications.getLastNotificationResponseAsync();
      if (last && !stopped && tapped(last.notification.request.identifier, last.notification.request.content)) {
        await Notifications.clearLastNotificationResponseAsync();
      }
    } catch {
      /* notifications are an extra: the app works without them */
    }
  })();
  return () => { stopped = true; subs.forEach((s) => s.remove()); };
}
