import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// SQL fragment for "request still in progress" statuses.
export const ACTIVE_STATUSES = `('pending','accepted','mechanic_assigned','on_the_way','arrived','in_progress')`;

// Where files received from staff and from the apps are stored.
export const UPLOAD_DIR = process.env.SM_UPLOAD_DIR
  ? resolve(process.env.SM_UPLOAD_DIR)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../../uploads');
