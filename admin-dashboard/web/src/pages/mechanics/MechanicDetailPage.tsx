import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, ExternalLink, FileText, Mail, MapPin, PauseCircle, Phone, PlayCircle, Radio, Search, ShieldX, Star,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { api } from '../../lib/api';
import { DOC_LABEL, fmtDate, fmtDateTime, fmtNumber, fmtRelative, VERIFICATION_LABEL } from '../../lib/format';
import type { MechanicDetail } from '../../lib/types';
import { Avatar, Badge, Button, Card, CardHeader, DescriptionList } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { EmptyState, ErrorState, PageLoading } from '../../components/ui/States';
import { AvailabilityDot, RequestStatusBadge, VerificationBadge } from '../../components/ui/StatusBadge';
import { DataTable } from '../../components/ui/Table';
import { Stars } from './Stars';

type Action = 'start_review' | 'approve' | 'reject' | 'suspend' | 'reactivate';

export default function MechanicDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, reload } = useApi<MechanicDetail>(`/mechanics/${id}`);
  const [action, setAction] = useState<Action | null>(null);
  const [changeAction, setChangeAction] = useState<'approve' | 'reject' | null>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const { mechanic: m, pendingChange, categories, documents, history, reviews, rating, stats, requests, requiredDocuments } = data;
  const status = m.verification_status;
  const haveDocs = new Set(documents.map((d) => d.doc_type));
  const missingDocs = requiredDocuments.filter((d) => !haveDocs.has(d));

  const run = async (reason: string) => {
    await api(`/mechanics/${m.id}/verification`, { method: 'POST', body: { action, reason: reason || undefined } });
    toast.success({
      start_review: 'Review started', approve: 'Mechanic approved', reject: 'Application rejected', suspend: 'Mechanic suspended', reactivate: 'Mechanic reactivated',
    }[action!], m.name);
    reload();
  };

  const verify = can('mechanics.verify');
  const manage = can('mechanics.manage');
  const actions: ReactNode[] = [];
  if (verify && status === 'pending') actions.push(<Button key="sr" icon={<Search className="size-4" />} onClick={() => setAction('start_review')}>Start review</Button>);
  if (verify && (status === 'pending' || status === 'under_review')) {
    actions.push(<Button key="rj" variant="danger-soft" icon={<ShieldX className="size-4" />} onClick={() => setAction('reject')}>Reject</Button>);
    actions.push(<Button key="ap" variant="primary" icon={<CheckCircle2 className="size-4" />} disabled={missingDocs.length > 0}
      title={missingDocs.length ? 'Required documents are missing' : undefined} onClick={() => setAction('approve')}>Approve</Button>);
  }
  if (manage && status === 'verified') actions.push(<Button key="su" variant="danger-soft" icon={<PauseCircle className="size-4" />} onClick={() => setAction('suspend')}>Suspend</Button>);
  if (manage && status === 'suspended') actions.push(<Button key="re" variant="primary" icon={<PlayCircle className="size-4" />} onClick={() => setAction('reactivate')}>Reactivate</Button>);

  const dialogs: Record<Action, { title: string; description: ReactNode; label: string; danger?: boolean; reason?: { label: string; required: boolean; minLength?: number; placeholder?: string } }> = {
    start_review: { title: 'Start review?', description: `Moves ${m.name}'s application to Under Review so the team knows it's being checked.`, label: 'Start review' },
    approve: {
      title: 'Approve this mechanic?', label: 'Approve',
      description: <>Confirm you have checked {m.name}'s identity proof, garage photos and any certificates. Once verified, they can be assigned assistance requests.</>,
      reason: { label: 'Review note', required: false, placeholder: 'e.g. Documents checked against originals on video call' },
    },
    reject: { title: 'Reject application?', label: 'Reject application', danger: true, description: `${m.name}'s application will be marked as rejected. The reason is kept on record.`, reason: { label: 'Reason for rejection', required: true, minLength: 10 } },
    suspend: {
      title: 'Suspend this mechanic?', label: 'Suspend', danger: true,
      description: <>{m.name} will be set offline and can't be assigned new requests while suspended.{stats.active > 0 && <span className="mt-2 block font-medium text-red-700">They have {stats.active} active request(s). Reassign them first.</span>}</>,
      reason: { label: 'Reason for suspension', required: true, minLength: 10 },
    },
    reactivate: { title: 'Reactivate this mechanic?', label: 'Reactivate', description: `${m.name} returns to Verified and can be assigned requests again.`, reason: { label: 'Reason for reactivation', required: true, minLength: 10 } },
  };
  const d = action ? dialogs[action] : null;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Mechanics', to: '/mechanics' }, { label: m.name }]}
        title={<span className="flex flex-wrap items-center gap-3"><Avatar name={m.name} className="size-10 text-sm" />{m.name}<VerificationBadge status={status} /></span>}
        description={`${m.business_name ?? 'Independent mechanic'} · ID ${m.id} · Applied ${fmtDate(m.applied_at)}`}
        actions={actions.length ? actions : undefined}
      />

      {m.status_reason && (status === 'rejected' || status === 'suspended') && (
        <div className={`mb-4 rounded-lg px-4 py-3 text-sm ring-1 ${status === 'rejected' ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-orange-50 text-orange-800 ring-orange-200'}`} role="note">
          <span className="font-medium">{VERIFICATION_LABEL[status]}:</span> {m.status_reason}
        </div>
      )}
      {pendingChange && (
        <div className="mb-4 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200" role="note">
          <p className="font-medium">The mechanic changed these details in the app{pendingChange.at ? ` (${fmtRelative(pendingChange.at)})` : ''}. Drivers still see the verified ones.</p>
          <ul className="mt-1.5 list-disc pl-5">
            {pendingChange.name && <li>Name: {m.name} to <span className="font-medium">{pendingChange.name}</span></li>}
            {pendingChange.business_name !== undefined && <li>Garage: {m.business_name ?? 'Independent'} to <span className="font-medium">{pendingChange.business_name ?? 'Independent'}</span></li>}
            {pendingChange.city && <li>City: {m.city} to <span className="font-medium">{pendingChange.city}</span></li>}
            {pendingChange.id_name && <li>New ID: <span className="font-medium">{pendingChange.id_type} - {pendingChange.id_name}</span>{' '}
              {verify && <a href={`/api/mechanics/${m.id}/pending-id-file`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent-600">View <ExternalLink className="size-3" /></a>}</li>}
          </ul>
          {verify && (
            <div className="mt-2.5 flex gap-2">
              <Button size="sm" variant="primary" onClick={() => setChangeAction('approve')}>Approve changes</Button>
              <Button size="sm" variant="danger-soft" onClick={() => setChangeAction('reject')}>Turn down</Button>
            </div>
          )}
        </div>
      )}
      {(status === 'pending' || status === 'under_review') && missingDocs.length > 0 && (
        <div className="mb-4 flex gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>Can't be approved yet. Missing required documents: <span className="font-medium">{missingDocs.map((x) => DOC_LABEL[x] ?? x).join(', ')}</span>.</p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Contact" />
            <div className="space-y-2.5 px-5 pb-5 text-sm">
              <a href={`tel:${m.phone.replace(/\s/g, '')}`} className="flex items-center gap-2.5 text-slate-700 hover:text-accent-600"><Phone className="size-4 text-slate-400" />{m.phone}</a>
              {m.email && <a href={`mailto:${m.email}`} className="flex items-center gap-2.5 break-all text-slate-700 hover:text-accent-600"><Mail className="size-4 shrink-0 text-slate-400" />{m.email}</a>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Service area & availability" />
            <DescriptionList className="px-5 pb-5" items={[
              { label: 'Base location', value: <span className="flex items-start gap-1.5"><MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" />{[m.area, m.city].filter(Boolean).join(', ')}</span> },
              { label: 'Service radius', value: `${m.service_radius_km} km` },
              { label: 'Availability', value: <AvailabilityDot availability={m.availability} /> },
              { label: 'Location sharing', value: m.location_sharing ? <span className="flex items-center gap-1.5"><Radio className="size-3.5 text-emerald-600" />On · updated {fmtRelative(m.location_updated_at)}</span> : 'Off' },
              { label: 'Experience', value: m.experience_years != null ? `${m.experience_years} years` : null },
              { label: 'Verified on', value: m.verified_at ? fmtDate(m.verified_at) : null },
            ]} />
          </Card>
          <Card>
            <CardHeader title="Service categories" />
            <div className="flex flex-wrap gap-1.5 px-5 pb-5">
              {categories.length ? categories.map((c) => <Badge key={c.id}>{c.name}</Badge>) : <p className="text-sm text-slate-400">None selected</p>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Submitted documents" description={`Required: ${requiredDocuments.map((x) => DOC_LABEL[x] ?? x).join(', ')}`} />
            {documents.length === 0 ? <EmptyState icon={<FileText className="size-5" />} title="No documents submitted" /> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileText className="size-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{DOC_LABEL[doc.doc_type] ?? doc.doc_type}
                          {requiredDocuments.includes(doc.doc_type) && <span className="ml-1.5 text-[11px] font-normal text-slate-400">required</span>}</p>
                        <p className="truncate text-xs text-slate-500">{doc.file_name} · {fmtDate(doc.uploaded_at)}</p>
                      </div>
                    </div>
                    {doc.has_file && can('mechanics.verify') ? (
                      <a href={`/api/mechanics/${m.id}/documents/${doc.id}/file`} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent-600 hover:text-accent-700">View <ExternalLink className="size-3" /></a>
                    ) : !doc.has_file ? (
                      <span className="text-[11px] text-slate-400" title="Only document details were received; no file is stored.">No file stored</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {documents.length > 0 && documents.every((x) => !x.has_file) && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                Only document details are on record. File upload from the mechanic app isn't connected yet.
              </p>
            )}
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Assigned jobs', stats.total], ['Active now', stats.active], ['Completed', stats.completed], ['Cancelled', stats.cancelled]].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-white p-4 ring-1 ring-slate-200/80">
                <p className="text-xs text-slate-500">{l}</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 tabular">{fmtNumber(v as number)}</p>
              </div>
            ))}
          </div>

          <Card>
            <CardHeader title="Ratings & reviews" description="Flagged reviews are excluded from the average" />
            {rating.count === 0 ? <EmptyState icon={<Star className="size-5" />} title="No reviews yet" /> : (
              <div className="grid gap-6 border-t border-slate-100 p-5 md:grid-cols-[200px_1fr]">
                <div>
                  <p className="text-3xl font-semibold text-slate-900 tabular">{rating.avg?.toFixed(1)}</p>
                  <Stars value={rating.avg ?? 0} size="size-4" />
                  <p className="mt-1 text-xs text-slate-500">{fmtNumber(rating.count)} reviews</p>
                  <ul className="mt-4 space-y-1.5">
                    {rating.distribution.map((r) => (
                      <li key={r.stars} className="flex items-center gap-2 text-xs text-slate-600">
                        <span className="w-3 tabular">{r.stars}</span>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <span className="block h-full rounded-full bg-amber-400" style={{ width: `${(r.count / rating.count) * 100}%` }} />
                        </span>
                        <span className="w-6 text-right tabular text-slate-500">{r.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <ul className="max-h-80 space-y-4 overflow-y-auto pr-1">
                  {reviews.map((r) => (
                    <li key={r.id}>
                      <div className="flex items-center gap-2"><Stars value={r.rating} />{r.flagged ? <Badge tone="red">Flagged</Badge> : null}</div>
                      <p className="mt-1 text-sm text-slate-700">{r.comment ?? <span className="text-slate-400">No written comment</span>}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{r.customer_name ?? 'Customer'} · {fmtDate(r.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Verification history" />
            <ol className="relative mx-5 mb-5 border-l border-slate-200">
              {history.map((h) => (
                <li key={h.id} className="mb-4 ml-4 last:mb-0">
                  <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-white bg-slate-300" aria-hidden />
                  <div className="flex flex-wrap items-center gap-2">
                    <VerificationBadge status={h.to_status} />
                    <span className="text-xs text-slate-500">{fmtDateTime(h.created_at)}{h.staff_name ? ` · by ${h.staff_name}` : ''}</span>
                  </div>
                  {h.reason && <p className="mt-1 text-sm text-slate-600">{h.reason}</p>}
                </li>
              ))}
            </ol>
          </Card>

          <Card>
            <CardHeader title="Assistance history" description="Latest 50 assigned requests" />
            {requests.length === 0 ? <EmptyState title="No requests assigned yet" /> : (
              <DataTable rows={requests} rowKey={(r) => r.id} rowHref={(r) => `/requests/${r.id}`} caption="Assistance history" columns={[
                { key: 'id', header: 'Request', cell: (r) => <span className="font-mono text-xs font-medium text-slate-900">{r.id}</span> },
                { key: 'cat', header: 'Category', cell: (r) => <span className="text-slate-600">{r.category}</span> },
                { key: 'city', header: 'City', hideBelow: 'md', cell: (r) => <span className="text-slate-600">{r.city}</span> },
                { key: 'date', header: 'Raised', hideBelow: 'sm', cell: (r) => <span className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</span> },
                { key: 'status', header: 'Status', cell: (r) => <RequestStatusBadge status={r.status} /> },
              ]} />
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog open={!!changeAction} onClose={() => setChangeAction(null)}
        onConfirm={async () => {
          await api(`/mechanics/${m.id}/profile-change`, { method: 'POST', body: { action: changeAction } });
          toast.success(changeAction === 'approve' ? 'Profile changes approved' : 'Profile changes turned down', m.name);
          reload();
        }}
        title={changeAction === 'approve' ? 'Approve these changes?' : 'Turn down these changes?'}
        description={changeAction === 'approve' ? 'Drivers and the console will show the new details. The new ID replaces the one you reviewed.'
          : "The mechanic's app goes back to the verified details and they are told the change was not approved."}
        confirmLabel={changeAction === 'approve' ? 'Approve' : 'Turn down'} tone={changeAction === 'approve' ? 'primary' : 'danger'} />

      {d && (
        <ConfirmDialog open={!!action} onClose={() => setAction(null)} onConfirm={run}
          title={d.title} description={d.description} confirmLabel={d.label} tone={d.danger ? 'danger' : 'primary'} reason={d.reason} />
      )}
    </>
  );
}
