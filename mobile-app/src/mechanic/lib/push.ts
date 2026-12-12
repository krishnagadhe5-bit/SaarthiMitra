/**
 * Push notifications for the mechanic app (new requests nearby, assignments, cancellations, account news).
 * The shared flow is in src/push/push.ts; the backend sends through Firebase Cloud Messaging.
 */
import { disablePush, enablePush, listenForPush } from "../../push/push";
import type { PushData, PushResult } from "../../push/push";
import * as api from "./api";

export type { PushResult };

/** Registers this phone for the signed-in mechanic. `ask` shows Android's permission dialog if needed. */
export const registerForPush = (ask = true): Promise<PushResult> => enablePush("mechanic", api.registerPush, { ask });

/** Stops notifications to this phone: before logout, and when the mechanic turns App notifications off. */
export const unregisterFromPush = (): Promise<void> => disablePush("mechanic", api.unregisterPush);

/** Where a tapped notification should take the mechanic. */
export function handleNotificationTap(data: PushData | undefined): string {
  if (data?.requestId && data.type === "sos") return `/mechanic/request/${data.requestId}`; // a request waiting to be accepted
  // accepted by, or assigned to, this mechanic; a cancelled request is shown (with its banner) on the same job screen
  if (data?.requestId && (data.type === "accepted" || data.type === "cancelled")) return `/mechanic/job/${data.requestId}`;
  return "/mechanic/notifications";
}

/** Follows token changes and notification taps while the mechanic app is open. Returns the stop function. */
export const listenForMechanicPush = (open: (href: string) => void): (() => void) =>
  listenForPush("mechanic", api.registerPush, (data) => open(handleNotificationTap(data)));
