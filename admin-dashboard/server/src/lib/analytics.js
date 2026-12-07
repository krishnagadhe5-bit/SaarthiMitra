// Usage analytics in Google Analytics 4, sent from this server (GA4 Measurement Protocol).
//
// Off until GA_MEASUREMENT_ID and GA_API_SECRET are both set. The secret stays on the server:
// the apps and the admin website load no Google script and hold no analytics key.
//
// What is sent: the event name, which app it came from and a few coarse labels (request type,
// problem category). What is never sent: names, phone numbers, emails, OTPs, passwords, addresses,
// coordinates, vehicle numbers or free text. People are counted through a one-way code derived
// from their account id, which cannot be turned back into the account.
// Analytics is separate from the operational database: nothing here is read back by the platform.
import { createHmac } from 'node:crypto';
import { afterCommit } from '../db/index.js';

const ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const TIMEOUT_MS = 5000;

/** @typedef {(payload: { client_id: string, events: { name: string, params: Record<string, string | number> }[] }) => Promise<void>} Sender */
/** @type {Sender | null} */
let sender = null;
let salt = '';

/** Reads the settings. Call once at startup. Returns a line for the startup log. */
export function initAnalytics() {
  const id = process.env.GA_MEASUREMENT_ID?.trim();
  const secret = process.env.GA_API_SECRET?.trim();
  if (!id && !secret) return 'off (GA_MEASUREMENT_ID and GA_API_SECRET are not set)';
  if (!id || !secret || !/^G-[A-Z0-9]{4,20}$/.test(id)) {
    console.error('[analytics] Set both GA_MEASUREMENT_ID (looks like G-XXXXXXXXXX) and GA_API_SECRET. Analytics is OFF.');
    return 'off (the Google Analytics settings are not valid)';
  }
  salt = secret;
  const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(id)}&api_secret=${encodeURIComponent(secret)}`;
  sender = async (payload) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Google Analytics answered ${res.status}`);
  };
  return `Google Analytics ${id}`;
}

export const analyticsConfigured = () => !!sender;
/** Tests only: replaces the connection to Google Analytics (null turns it off). */
export function setAnalyticsSender(fn) { sender = fn; salt = fn ? 'test' : ''; }

/** A stable code for one account that reveals nothing about it. */
const clientId = (app, actorId) => createHmac('sha256', salt).update(`${app}:${actorId}`).digest('hex').slice(0, 32);

const LABEL = /^[A-Za-z0-9_ .-]{1,40}$/; // labels are fixed words chosen in code; anything else is dropped

/**
 * Records one event once the surrounding change is saved. Never throws and never delays the request.
 * @param {'driver_app' | 'mechanic_app' | 'admin_console'} app
 * @param {number} actorId the account's id in its own table (only its one-way code leaves the server)
 * @param {string} name GA4 event name, e.g. 'login'
 * @param {Record<string, string | number | null | undefined>} [params] coarse labels only, never personal data
 */
export function track(app, actorId, name, params = {}) {
  if (!sender) return;
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => typeof v === 'number' || (typeof v === 'string' && LABEL.test(v))));
  const payload = { client_id: clientId(app, actorId), events: [{ name, params: { app, engagement_time_msec: 1, ...clean } }] };
  afterCommit(async () => {
    try {
      await sender?.(payload);
    } catch (err) {
      console.warn(`[analytics] ${name} was not recorded: ${err.message}`);
    }
  });
}
