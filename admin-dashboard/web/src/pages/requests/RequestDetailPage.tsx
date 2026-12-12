import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRightCircle, Car, Clock, ExternalLink, Lock, Mail, MapPin, Phone, Radio, Repeat, UserPlus, XCircle,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { api } from '../../lib/api';
import { fmtDateTime, fmtDuration, fmtRelative, REQUEST_STATUS_LABEL } from '../../lib/format';
import type { RequestDetail } from '../../lib/types';
import { Avatar, Button, Card, CardHeader, DescriptionList, cx } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { ErrorState, PageLoading } from '../../components/ui/States';
import { AccountBadge, AvailabilityDot, PriorityBadge, RequestStatusBadge } from '../../components/ui/StatusBadge';
import { AssignDialog } from './AssignDialog';
import { StatusDialog } from './StatusDialog';
import { Stars } from '../mechanics/Stars';
import { RelatedTickets } from '../support/RelatedTickets';

const ACTOR: Record<string, string> = { customer: 'Customer', mechanic: 'Mechanic', staff: 'Staff', system: 'System' };

export default function RequestDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, reload } = useApi<RequestDetail>(`/requests/${id}`);
  const [dialog, setDialog] = useState<null | 'assign' | 'status' | 'cancel'>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const { request: r, customer, mechanic, events, review, photos, allowed, category } = data;
  const manage = can('requests.manage');
  const terminal = r.status === 'completed' || r.status === 'cancelled';
  const done = () => { setDialog(null); reload(); };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Requests', to: '/requests' }, { label: r.id }]}
        title={<span className="flex flex-wrap items-center gap-3"><span className="font-mono">{r.id}</span><RequestStatusBadge status={r.status} />{r.priority !== 'normal' && <PriorityBadge priority={r.priority} />}</span>}
        description={<>{category.name} · Raised {fmtDateTime(r.created_at)}{!terminal && <> · open for {fmtDuration(r.created_at)}</>}</>}
        actions={manage && !terminal ? <>
          {allowed.cancel && <Button variant="danger-soft" icon={<XCircle className="size-4" />} onClick={() => setDialog('cancel')}>Cancel request</Button>}
          {allowed.nextStatuses.length > 0 && <Button icon={<ArrowRightCircle className="size-4" />} onClick={() => setDialog('status')}>Update progress</Button>}
          {allowed.assign && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setDialog('assign')}>Assign mechanic</Button>}
          {allowed.reassign && <Button variant="primary" icon={<Repeat className="size-4" />} onClick={() => setDialog('assign')}>Reassign</Button>}
        </> : undefined}
      />

      {r.status === 'cancelled' && (
        <div className="mb-4 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200" role="note">
          <span className="font-medium">Cancelled{r.cancelled_by ? ` by ${r.cancelled_by}` : ''}</span> on {fmtDateTime(r.cancelled_at)}. {r.cancel_reason}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Problem reported" />
            <div className="px-5 pb-5">
              <p className="text-sm text-slate-800">{r.description ?? <span className="text-slate-400">No description provided.</span>}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500"><Car className="size-3.5" /> Vehicle</p>
                  <p className="text-sm font-medium text-slate-900">{r.vehicle_model ?? '—'}</p>
                  <p className="text-xs text-slate-600">{r.vehicle_type} · <span className="font-mono">{r.vehicle_number}</span></p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500"><MapPin className="size-3.5" /> Customer location</p>
                  <p className="text-sm text-slate-900">{r.address ?? r.city}</p>
                  {r.lat != null && r.lng != null && (
                    <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=15/${r.lat}/${r.lng}`} target="_blank" rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-accent-600 hover:text-accent-700">
                      {r.lat.toFixed(4)}, {r.lng.toFixed(4)} <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {photos.length > 0 && (
            <Card>
              <CardHeader title="Photos" description="Sent from the driver and mechanic apps. Select a photo to open it full size." />
              <ul className="grid grid-cols-2 gap-3 px-5 pb-5 sm:grid-cols-3">
                {photos.map((p) => {
                  const src = `/api/requests/${encodeURIComponent(r.id)}/photos/${encodeURIComponent(p.id)}`;
                  const from = p.kind === 'request' ? 'From the driver' : 'Completed work, from the mechanic';
                  return (
                    <li key={p.id}>
                      <a href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-slate-50 hover:border-accent-600">
                        <img src={src} alt={p.description ?? from} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                      </a>
                      <p className="mt-1.5 text-xs font-medium text-slate-700">{from}</p>
                      {p.description && <p className="text-xs text-slate-600">{p.description}</p>}
                      <p className="text-xs text-slate-500">{fmtDateTime(p.created_at)}</p>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Progress timeline" description="Every status change, who made it, and when" />
            <ol className="mx-5 mb-5">
              {events.map((e, i) => {
                const last = i === events.length - 1;
                return (
                  <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
                    {!last && <span className="absolute left-[7px] top-5 h-[calc(100%-12px)] w-px bg-slate-200" aria-hidden />}
                    <span className={cx('relative mt-1 size-[15px] shrink-0 rounded-full border-2',
                      last && !terminal ? 'border-accent-500 bg-accent-100' : 'border-slate-300 bg-white')} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium text-slate-900">{REQUEST_STATUS_LABEL[e.status]}</span>
                        <span className="text-xs text-slate-500">{fmtDateTime(e.created_at)}</span>
                        {i > 0 && <span className="text-[11px] text-slate-400">+{fmtDuration(events[i - 1]!.created_at, e.created_at)}</span>}
                      </div>
                      <p className="text-xs text-slate-500">{ACTOR[e.actor_type]}{e.actor_name && e.actor_type !== 'system' ? ` · ${e.actor_name}` : ''}</p>
                      {e.note && <p className="mt-1 text-sm text-slate-600">{e.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          {review && (
            <Card>
              <CardHeader title="Customer review" />
              <div className="px-5 pb-5">
                <Stars value={review.rating} size="size-4" />
                <p className="mt-2 text-sm text-slate-700">{review.comment ?? <span className="text-slate-400">No written comment</span>}</p>
                <p className="mt-1 text-xs text-slate-400">{fmtDateTime(review.created_at)}</p>
              </div>
            </Card>
          )}
          <RelatedTickets customer={{ id: customer.id, name: customer.name }} requestId={r.id} />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Customer" actions={can('users.view') ? <Link to={`/users/${customer.id}`} className="text-xs font-medium text-accent-600 hover:text-accent-700">View profile</Link> : undefined} />
            <div className="px-5 pb-5">
              <div className="flex items-center gap-3">
                <Avatar name={customer.name} />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{customer.name}</p>
                  <AccountBadge status={customer.status as 'active' | 'inactive'} blocked={customer.blocked} />
                </div>
              </div>
              <div className="mt-4 space-y-2 text-sm">
                {customer.contact_masked ? (
                  <>
                    <p className="flex items-center gap-2.5 text-slate-600 tabular"><Phone className="size-4 text-slate-400" />{customer.phone}</p>
                    <p className="flex items-center gap-1.5 text-xs text-slate-400"><Lock className="size-3" /> Full contact details need customer access.</p>
                  </>
                ) : (
                  <>
                    <a href={`tel:${customer.phone.replace(/\s/g, '')}`} className="flex items-center gap-2.5 text-slate-700 hover:text-accent-600"><Phone className="size-4 text-slate-400" />{customer.phone}</a>
                    {customer.email && <a href={`mailto:${customer.email}`} className="flex items-center gap-2.5 break-all text-slate-700 hover:text-accent-600"><Mail className="size-4 shrink-0 text-slate-400" />{customer.email}</a>}
                  </>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Assigned mechanic" actions={mechanic && can('mechanics.view') ? <Link to={`/mechanics/${mechanic.id}`} className="text-xs font-medium text-accent-600 hover:text-accent-700">View profile</Link> : undefined} />
            <div className="px-5 pb-5">
              {!mechanic ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center">
                  <p className="text-sm text-slate-600">No mechanic assigned</p>
                  {manage && allowed.assign && <Button size="sm" variant="primary" className="mt-3" icon={<UserPlus className="size-3.5" />} onClick={() => setDialog('assign')}>Assign mechanic</Button>}
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3">
                    <Avatar name={mechanic.name} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{mechanic.name}</p>
                      <p className="truncate text-xs text-slate-500">{mechanic.business_name ?? 'Independent'}</p>
                    </div>
                  </div>
                  <DescriptionList className="mt-4" items={[
                    { label: 'Phone', value: <a href={`tel:${mechanic.phone.replace(/\s/g, '')}`} className="hover:text-accent-600">{mechanic.phone}</a> },
                    { label: 'Base', value: [mechanic.area, mechanic.city].filter(Boolean).join(', ') },
                    { label: 'Availability', value: <AvailabilityDot availability={mechanic.availability} /> },
                    {
                      label: 'Live distance', value: !mechanic.location_sharing || !mechanic.live
                        ? <span className="text-slate-400">{mechanic.location_sharing ? 'No position reported yet' : 'Location sharing off'}</span>
                        : mechanic.live.fresh
                          ? <span className="flex items-center gap-1.5"><Radio className="size-3.5 text-emerald-600" />{mechanic.live.distance_km != null ? `${mechanic.live.distance_km} km` : '—'} · {fmtRelative(mechanic.live.updated_at)}</span>
                          : <span className="text-amber-700">Last position {fmtRelative(mechanic.live.updated_at)} (stale)</span>,
                    },
                  ]} />
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Key times" />
            <DescriptionList className="px-5 pb-5" items={[
              { label: 'Raised', value: fmtDateTime(r.created_at) },
              { label: 'Last update', value: <span className="flex items-center gap-1.5"><Clock className="size-3.5 text-slate-400" />{fmtRelative(r.updated_at)}</span> },
              ...(r.completed_at ? [{ label: 'Completed', value: fmtDateTime(r.completed_at) }, { label: 'Resolution time', value: fmtDuration(r.created_at, r.completed_at) }] : []),
            ]} />
          </Card>
        </div>
      </div>

      <AssignDialog open={dialog === 'assign'} onClose={() => setDialog(null)} onDone={done}
        requestId={r.id} reassign={allowed.reassign} currentMechanic={mechanic?.name ?? null} />
      <StatusDialog open={dialog === 'status'} onClose={() => setDialog(null)} onDone={done}
        requestId={r.id} current={r.status} options={allowed.nextStatuses} needsFinalAmount={!!allowed.needsFinalAmount} />
      <ConfirmDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} tone="danger"
        title="Cancel this request?" confirmLabel="Cancel request"
        description={<>Request <span className="font-mono">{r.id}</span> for {customer.name} will be closed as cancelled.{mechanic && <> {mechanic.name} will be released from the job.</>} This can't be undone.</>}
        reason={{ label: 'Reason for cancellation', required: true, minLength: 10, placeholder: 'e.g. Duplicate request; customer confirmed by phone' }}
        onConfirm={async (reason) => {
          await api(`/requests/${r.id}/cancel`, { method: 'POST', body: { reason } });
          toast.success('Request cancelled', r.id);
          reload();
        }} />
    </>
  );
}
