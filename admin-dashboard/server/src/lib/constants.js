import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// SQL fragment for "request still in progress" statuses.
export const ACTIVE_STATUSES = `('pending','accepted','mechanic_assigned','on_the_way','arrived','in_progress')`;

// A request still waiting for a mechanic after this many minutes is flagged to staff (requests list, dashboard).
// It must be well under OPEN_REQUEST_TTL_MINUTES, or the request is closed before anyone sees the alert.
export const UNASSIGNED_ALERT_MINUTES = 20;

// An open request nobody accepted within this many minutes is cancelled by the system (see lib/mobile.js expireOpenRequests).
// Requests staff marked "Accepted / arranging help" are left open: staff are handling them.
export const OPEN_REQUEST_TTL_MINUTES = 60;
export const EXPIRED_REASON = 'No mechanic accepted in time';

// The driver may cancel with reason 'mechanic_no_show' when the assigned mechanic has not arrived this long after accepting.
export const NO_SHOW_MINUTES = 45;

// The driver's and the mechanic's phone numbers are shown to each other only while a request is active and this many hours after it ends.
export const PHONE_RETENTION_HOURS = 24;

// Where files received from staff and from the apps are stored.
export const UPLOAD_DIR = process.env.SM_UPLOAD_DIR
  ? resolve(process.env.SM_UPLOAD_DIR)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../../uploads');

// A completed job with no payment recorded for this many days is flagged to finance staff (payable requests, dashboard).
export const UNRECORDED_ALERT_DAYS = 3;
