import { CheckCircle2, CircleDashed, Clock, RotateCcw, ShieldX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, type Tone } from '../../components/ui/primitives';

/** Verification statuses as the driver app stores them. */
export type DriverDocStatus = 'NOT_SUBMITTED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'RESUBMISSION_REQUIRED';

const i = 'size-3';
const STATUS: Record<DriverDocStatus, [Tone, ReactNode, string]> = {
  NOT_SUBMITTED: ['neutral', <CircleDashed className={i} />, 'Not submitted'],
  PENDING_VERIFICATION: ['amber', <Clock className={i} />, 'Waiting for review'],
  VERIFIED: ['green', <CheckCircle2 className={i} />, 'Verified'],
  REJECTED: ['red', <ShieldX className={i} />, 'Rejected'],
  RESUBMISSION_REQUIRED: ['orange', <RotateCcw className={i} />, 'Changed, not resubmitted'],
};

export function DriverDocBadge({ status }: { status: string }) {
  const [tone, icon, label] = STATUS[status as DriverDocStatus] ?? ['neutral', null, status];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}

export const DRIVER_DOC_LABEL: Record<string, string> = {
  LICENCE_FRONT: 'Licence – front', LICENCE_BACK: 'Licence – back', RC: 'Registration certificate (RC)', TRUCK_PHOTO: 'Truck photo',
};

const ACRONYMS = new Set(['CNG', 'LNG', 'RC']);
/** Turns an app code such as OPEN_BODY or DIESEL into words ("Open body", "Diesel"). Codes that are not in the app's upper-case form are shown as typed. */
export function humanizeCode(v: string | null | undefined): string | null {
  if (!v) return null;
  if (!/^[A-Z0-9_]+$/.test(v) || ACRONYMS.has(v)) return v;
  const s = v.toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
