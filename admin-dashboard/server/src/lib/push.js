// Push notifications to the driver and mechanic apps through Firebase Cloud Messaging (FCM).
//
// Off until FIREBASE_SERVICE_ACCOUNT holds the service-account key of the Firebase project
// (the JSON file's content, or that content base64-encoded). The key never leaves this server.
// Without it nothing is sent and nothing is claimed: the apps still show their in-app lists.
//
// Device tokens live in `app_devices`. Tokens that Firebase reports as no longer valid are deleted.
import { getDb, nowIso } from '../db/index.js';

/**
 * Sends one message to many device tokens and reports, per token, what Firebase answered.
 * @typedef {(tokens: string[], message: { title: string, body: string, data: Record<string, string>, channel: string }) => Promise<{ ok: boolean, dead: boolean, error?: string }[]>} Sender
 */
/** @type {Sender | null} */
let sender = null;

/** Notification channels the apps create on Android. */
export const CHANNEL = { sos: 'sos', updates: 'updates' };
const FCM_BATCH = 500; // most tokens Firebase accepts in one multicast call
// Firebase's answers that mean "this token will never work again".
const DEAD_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

function readServiceAccount(raw) {
  const text = raw.trim();
  const json = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8'));
  if (json.type !== 'service_account' || !json.project_id || !json.client_email || !json.private_key) {
    throw new Error('it is not a Firebase service-account key (project_id, client_email and private_key are required)');
  }
  return json;
}

/** Connects to Firebase when the key is set. Call once at startup. Returns a line for the startup log. */
export async function initPush() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return 'off (FIREBASE_SERVICE_ACCOUNT is not set)';
  let account;
  try {
    account = readServiceAccount(raw);
  } catch (err) {
    // A wrong key must not take the whole server down; push stays off and the log says why.
    console.error(`[push] FIREBASE_SERVICE_ACCOUNT could not be used: ${err.message}. Push notifications are OFF.`);
    return 'off (FIREBASE_SERVICE_ACCOUNT is not valid)';
  }
  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getMessaging } = await import('firebase-admin/messaging');
  const messaging = getMessaging(initializeApp({ credential: cert({ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key }) }));
  sender = async (tokens, m) => {
    const res = await messaging.sendEachForMulticast({
      tokens,
      notification: { title: m.title, body: m.body },
      data: m.data,
      android: { priority: 'high', notification: { channelId: m.channel, sound: 'default' } },
    });
    return res.responses.map((r) => ({ ok: r.success, dead: DEAD_TOKEN.has(r.error?.code), error: r.error?.code }));
  };
  return `Firebase Cloud Messaging, project ${account.project_id}`;
}

export const pushConfigured = () => !!sender;
/** Tests only: replaces the connection to Firebase (null turns push off). */
export function setPushSender(fn) { sender = fn; }

/* ---------------- device tokens ---------------- */

const MAX_DEVICES = 5; // phones kept per account; the oldest are dropped
export const validPushToken = (t) => typeof t === 'string' && t.length >= 32 && t.length <= 4096 && /^[A-Za-z0-9_:.\-]+$/.test(t);

/** Links this phone's token to the signed-in account. A phone belongs to whoever signed in on it last. */
export async function saveDevice(actorType, actorId, token, platform) {
  const db = getDb();
  const now = nowIso();
  await db.prepare(`INSERT INTO app_devices (actor_type, actor_id, token, platform, created_at, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT (token) DO UPDATE SET actor_type = excluded.actor_type, actor_id = excluded.actor_id, platform = excluded.platform, updated_at = excluded.updated_at`)
    .run(actorType, actorId, token, platform, now, now);
  await db.prepare(`DELETE FROM app_devices WHERE actor_type = ? AND actor_id = ? AND id NOT IN
    (SELECT id FROM app_devices WHERE actor_type = ? AND actor_id = ? ORDER BY updated_at DESC, id DESC LIMIT ${MAX_DEVICES})`).run(actorType, actorId, actorType, actorId);
}

export async function removeDevice(actorType, actorId, token) {
  await getDb().prepare('DELETE FROM app_devices WHERE actor_type = ? AND actor_id = ? AND token = ?').run(actorType, actorId, token);
}

/* ---------------- sending ---------------- */

/**
 * Leaves out the accounts that switched this kind of notification off in the app's settings:
 * drivers choose "Service updates" and "Announcements" separately, mechanics have one "App notifications" switch.
 */
async function wanting(db, actorType, actorIds, type) {
  const marks = actorIds.map(() => '?').join(',');
  const rows = actorType === 'driver'
    ? await db.prepare(`SELECT user_id AS id, data FROM driver_profiles WHERE user_id IN (${marks})`).all(...actorIds)
    : await db.prepare(`SELECT id, data FROM mechanic_accounts WHERE id IN (${marks})`).all(...actorIds);
  const off = new Set(rows.filter((r) => {
    const d = JSON.parse(r.data);
    if (actorType === 'mechanic') return d.settings?.notifyPush === false;
    return (type === 'announcement' ? d.notificationPrefs?.announcements : d.notificationPrefs?.service) === false;
  }).map((r) => r.id));
  return actorIds.filter((id) => !off.has(id));
}

/**
 * Sends a push to every phone of these accounts that is still signed in.
 * Never throws: a delivery problem must not fail the request that caused the notification.
 * @param {'driver' | 'mechanic'} actorType
 * @param {number[]} actorIds
 * @param {{ title: string, body: string, data?: Record<string, unknown>, channel?: string }} message
 * @returns {Promise<Set<number>>} the accounts Firebase accepted at least one message for
 */
export async function pushTo(actorType, actorIds, message) {
  const reached = new Set();
  if (!sender || !actorIds.length) return reached;
  try {
    const db = getDb();
    const now = nowIso();
    actorIds = await wanting(db, actorType, actorIds, message.data?.type);
    if (!actorIds.length) return reached;
    // A phone whose sign-in has run out no longer receives that account's notifications.
    const devices = await db.prepare(`SELECT d.id, d.actor_id, d.token FROM app_devices d
      WHERE d.actor_type = ? AND d.actor_id IN (${actorIds.map(() => '?').join(',')})
        AND EXISTS (SELECT 1 FROM app_sessions s WHERE s.actor_type = d.actor_type AND s.actor_id = d.actor_id
                    AND (s.access_expires_at > ? OR s.refresh_expires_at > ?))`).all(actorType, ...actorIds, now, now);
    // `role` lets a phone used for both apps ignore a tap meant for the other one.
    const data = Object.fromEntries(Object.entries({ ...message.data, role: actorType }).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
    const payload = { title: message.title, body: message.body, data, channel: message.channel ?? CHANNEL.updates };
    const dead = [];
    for (let i = 0; i < devices.length; i += FCM_BATCH) {
      const batch = devices.slice(i, i + FCM_BATCH);
      const results = await sender(batch.map((d) => d.token), payload);
      results.forEach((r, n) => {
        if (r.ok) reached.add(batch[n].actor_id);
        else if (r.dead) dead.push(batch[n].id);
        else console.warn(`[push] not delivered to ${actorType} ${batch[n].actor_id}: ${r.error ?? 'unknown error'}`);
      });
    }
    if (dead.length) await db.prepare(`DELETE FROM app_devices WHERE id IN (${dead.map(() => '?').join(',')})`).run(...dead);
  } catch (err) {
    console.error(`[push] sending failed: ${err.message}`);
  }
  return reached;
}
