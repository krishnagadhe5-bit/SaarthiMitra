import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// SQL fragment for "request still in progress" statuses.
export const ACTIVE_STATUSES = `('pending','accepted','mechanic_assigned','on_the_way','arrived','in_progress')`;

// A request still waiting for a mechanic after this many hours is flagged to staff (requests list, dashboard).
export const UNASSIGNED_ALERT_HOURS = 2;

// An open request nobody accepted within this many minutes is cancelled by the system (see lib/mobile.js expireOpenRequests).
export const OPEN_REQUEST_TTL_MINUTES = 60;
export const EXPIRED_REASON = 'No mechanic accepted in time';

// The driver may cancel with reason 'mechanic_no_show' when the assigned mechanic has not arrived this long after accepting.
export const NO_SHOW_MINUTES = 45;

// Where files received from staff and from the apps are stored.
export const UPLOAD_DIR = process.env.SM_UPLOAD_DIR
  ? resolve(process.env.SM_UPLOAD_DIR)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../../uploads');
