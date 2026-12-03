import {
  AlertOctagon, BadgeCheck, Ban, CheckCircle2, CircleDashed, Clock, Hourglass, Navigation, PauseCircle,
  ShieldAlert, ShieldCheck, ShieldX, UserCheck, Wrench, XCircle, MapPin, Search, Zap, CircleDot, MessageCircleQuestion, Lock, ArrowDown, Siren,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, type Tone } from './primitives';
import { REQUEST_STATUS_LABEL, VERIFICATION_LABEL } from '../../lib/format';
import type { Priority, RequestStatus, TicketPriority, TicketStatus, VerificationStatus } from '../../lib/types';

const i = 'size-3';

// Status meaning is always icon + label, never colour alone.
const REQUEST: Record<RequestStatus, [Tone, ReactNode]> = {
  pending: ['amber', <Hourglass className={i} />],
  accepted: ['sky', <CircleDashed className={i} />],
  mechanic_assigned: ['blue', <UserCheck className={i} />],
  on_the_way: ['violet', <Navigation className={i} />],
  arrived: ['violet', <MapPin className={i} />],
  in_progress: ['blue', <Wrench className={i} />],
  completed: ['green', <CheckCircle2 className={i} />],
  cancelled: ['neutral', <XCircle className={i} />],
};

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  const [tone, icon] = REQUEST[status] ?? ['neutral', null];
  return <Badge tone={tone} icon={icon}>{REQUEST_STATUS_LABEL[status] ?? status}</Badge>;
}

const VERIFY: Record<VerificationStatus, [Tone, ReactNode]> = {
  pending: ['amber', <Clock className={i} />],
  under_review: ['sky', <Search className={i} />],
  verified: ['green', <ShieldCheck className={i} />],
  rejected: ['red', <ShieldX className={i} />],
  suspended: ['orange', <PauseCircle className={i} />],
};

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const [tone, icon] = VERIFY[status] ?? ['neutral', null];
  return <Badge tone={tone} icon={icon}>{VERIFICATION_LABEL[status] ?? status}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  if (priority === 'emergency') return <Badge tone="red" icon={<AlertOctagon className={i} />}>Emergency</Badge>;
  if (priority === 'high') return <Badge tone="orange" icon={<Zap className={i} />}>High</Badge>;
  return <Badge tone="neutral">Normal</Badge>;
}

export function AccountBadge({ status, blocked }: { status: 'active' | 'inactive'; blocked: boolean }) {
  if (blocked) return <Badge tone="red" icon={<Ban className={i} />}>Blocked</Badge>;
  if (status === 'inactive') return <Badge tone="neutral" icon={<ShieldAlert className={i} />}>Inactive</Badge>;
  return <Badge tone="green" icon={<BadgeCheck className={i} />}>Active</Badge>;
}

export function AvailabilityDot({ availability }: { availability: 'online' | 'offline' | string }) {
  const online = availability === 'online';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-700">
      <span className={`size-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />
      {online ? 'Online' : 'Offline'}
    </span>
  );
}

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open', in_progress: 'In Progress', waiting: 'Waiting for Response', resolved: 'Resolved', closed: 'Closed',
};
const TICKET: Record<TicketStatus, [Tone, ReactNode]> = {
  open: ['amber', <CircleDot className={i} />],
  in_progress: ['blue', <Wrench className={i} />],
  waiting: ['violet', <MessageCircleQuestion className={i} />],
  resolved: ['green', <CheckCircle2 className={i} />],
  closed: ['neutral', <Lock className={i} />],
};
export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const [tone, icon] = TICKET[status] ?? ['neutral', null];
  return <Badge tone={tone} icon={icon}>{TICKET_STATUS_LABEL[status] ?? status}</Badge>;
}

export function TicketPriorityBadge({ priority }: { priority: TicketPriority }) {
  if (priority === 'urgent') return <Badge tone="red" icon={<Siren className={i} />}>Urgent</Badge>;
  if (priority === 'high') return <Badge tone="orange" icon={<Zap className={i} />}>High</Badge>;
  if (priority === 'low') return <Badge tone="neutral" icon={<ArrowDown className={i} />}>Low</Badge>;
  return <Badge tone="neutral">Normal</Badge>;
}
