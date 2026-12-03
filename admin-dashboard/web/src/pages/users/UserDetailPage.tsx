import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, Mail, Phone, Power, ShieldCheck, Star } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime, fmtNumber, fmtRelative } from '../../lib/format';
import type { UserDetail } from '../../lib/types';
import { Avatar, Button, Card, CardHeader, DescriptionList } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { EmptyState, ErrorState, PageLoading } from '../../components/ui/States';
import { AccountBadge, RequestStatusBadge } from '../../components/ui/StatusBadge';
import { DataTable } from '../../components/ui/Table';
import { Stars } from '../mechanics/Stars';
import { RelatedTickets } from '../support/RelatedTickets';

type Action = 'deactivate' | 'activate' | 'block' | 'unblock';

export default function UserDetailPage() {
  const { id } = useParams();
  const { can, meta } = useAuth();
  const toast = useToast();
  const { data, error, reload } = useApi<UserDetail>(`/users/${id}`);
  const [action, setAction] = useState<Action | null>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const { user, stats, requests, reviews } = data;

  const run = async (reason: string) => {
    if (action === 'activate' || action === 'deactivate') {
      await api(`/users/${user.id}/status`, { method: 'POST', body: { status: action === 'activate' ? 'active' : 'inactive', reason: reason || undefined } });
    } else {
      await api(`/users/${user.id}/block`, { method: 'POST', body: { blocked: action === 'block', reason } });
    }
    toast.success({ activate: 'Account activated', deactivate: 'Account deactivated', block: 'Account blocked', unblock: 'Account unblocked' }[action!], user.name);
    reload();
  };

  // Until the customer app checks account status against this backend, these
  // actions change the admin record only — say so instead of over-promising.
  const synced = meta?.integrations.customerAppSync;
  const note = synced ? '' : ' Note: the customer app is not connected to this backend yet, so this changes the admin record only.';
  const dialogs: Record<Action, { title: string; description: string; label: string; danger: boolean; reason: { label: string; required: boolean; minLength?: number } }> = {
    deactivate: { title: 'Deactivate account?', description: `${user.name}'s account will be marked inactive and blocked from raising new assistance requests.${note}`, label: 'Deactivate', danger: true, reason: { label: 'Reason', required: true, minLength: 5 } },
    activate: { title: 'Activate account?', description: `${user.name}'s account will be marked active again.${note}`, label: 'Activate', danger: false, reason: { label: 'Note', required: false } },
    block: { title: 'Block this customer?', description: `Blocking removes ${user.name}'s access to the platform entirely. Use it for fraud or abuse, and record why.${note}`, label: 'Block account', danger: true, reason: { label: 'Reason for blocking', required: true, minLength: 5 } },
    unblock: { title: 'Unblock this customer?', description: `${user.name} will regain access to the platform.${note}`, label: 'Unblock', danger: false, reason: { label: 'Reason for unblocking', required: true, minLength: 5 } },
  };
  const d = action ? dialogs[action] : null;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Customers', to: '/users' }, { label: user.name }]}
        title={<span className="flex flex-wrap items-center gap-3"><Avatar name={user.name} className="size-10 text-sm" />{user.name}<AccountBadge status={user.status} blocked={user.blocked} /></span>}
        description={`Customer ID ${user.id} · Registered ${fmtDate(user.registered_at)}`}
        actions={<>
          {can('users.manage') && (user.status === 'active'
            ? <Button icon={<Power className="size-4" />} onClick={() => setAction('deactivate')}>Deactivate</Button>
            : <Button icon={<Power className="size-4" />} onClick={() => setAction('activate')}>Activate</Button>)}
          {can('users.block') && (user.blocked
            ? <Button icon={<ShieldCheck className="size-4" />} onClick={() => setAction('unblock')}>Unblock</Button>
            : <Button variant="danger-soft" icon={<Ban className="size-4" />} onClick={() => setAction('block')}>Block</Button>)}
        </>}
      />

      {user.blocked && user.block_reason && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200" role="note">
          <span className="font-medium">Blocked:</span> {user.block_reason}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Contact" />
            <div className="space-y-2.5 px-5 pb-5 text-sm">
              <a href={`tel:${user.phone.replace(/\s/g, '')}`} className="flex items-center gap-2.5 text-slate-700 hover:text-accent-600"><Phone className="size-4 text-slate-400" />{user.phone}</a>
              {user.email
                ? <a href={`mailto:${user.email}`} className="flex items-center gap-2.5 break-all text-slate-700 hover:text-accent-600"><Mail className="size-4 shrink-0 text-slate-400" />{user.email}</a>
                : <p className="flex items-center gap-2.5 text-slate-400"><Mail className="size-4" />No email on file</p>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Account" />
            <DescriptionList className="px-5 pb-5" items={[
              { label: 'Status', value: <AccountBadge status={user.status} blocked={user.blocked} /> },
              { label: 'Registered', value: fmtDateTime(user.registered_at) },
              { label: 'Last active', value: fmtRelative(user.last_active_at) },
              { label: 'City', value: user.city },
            ]} />
          </Card>
          <Card>
            <CardHeader title="Vehicle" />
            <DescriptionList className="px-5 pb-5" items={[
              { label: 'Type', value: user.vehicle_type },
              { label: 'Model', value: user.vehicle_model },
              { label: 'Registration', value: user.vehicle_number && <span className="font-mono text-xs">{user.vehicle_number}</span> },
            ]} />
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Total requests', stats.total], ['Active', stats.active], ['Completed', stats.completed], ['Cancelled', stats.cancelled]].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-white p-4 ring-1 ring-slate-200/80">
                <p className="text-xs text-slate-500">{l}</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 tabular">{fmtNumber(v as number)}</p>
              </div>
            ))}
          </div>
          <Card>
            <CardHeader title="Assistance history" description={requests.length === 100 ? 'Latest 100 requests' : undefined} />
            {requests.length === 0 ? <EmptyState title="No assistance requests yet" /> : (
              <DataTable rows={requests} rowKey={(r) => r.id} rowHref={(r) => `/requests/${r.id}`} caption="Assistance history" columns={[
                { key: 'id', header: 'Request', cell: (r) => <span className="font-mono text-xs font-medium text-slate-900">{r.id}</span> },
                { key: 'cat', header: 'Category', cell: (r) => <span className="text-slate-600">{r.category}</span> },
                { key: 'mech', header: 'Mechanic', hideBelow: 'md', cell: (r) => r.mechanic_id ? <Link to={`/mechanics/${r.mechanic_id}`} className="text-slate-700 hover:text-accent-600">{r.mechanic_name}</Link> : <span className="text-slate-400">—</span> },
                { key: 'date', header: 'Raised', hideBelow: 'sm', cell: (r) => <span className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</span> },
                { key: 'status', header: 'Status', cell: (r) => <RequestStatusBadge status={r.status} /> },
              ]} />
            )}
          </Card>
          <Card>
            <CardHeader title="Reviews given" />
            {reviews.length === 0 ? <EmptyState icon={<Star className="size-5" />} title="No reviews yet" /> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {reviews.map((r) => (
                  <li key={r.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <Stars value={r.rating} />
                      <span className="text-xs text-slate-400">{fmtDate(r.created_at)}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{r.comment ?? <span className="text-slate-400">No written comment</span>}</p>
                    <p className="mt-1 text-xs text-slate-500">For {r.mechanic_name} · <Link to={`/requests/${r.request_id}`} className="hover:text-accent-600">{r.request_id}</Link></p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <RelatedTickets customer={{ id: user.id, name: user.name }} />
        </div>
      </div>

      {d && (
        <ConfirmDialog open={!!action} onClose={() => setAction(null)} onConfirm={run}
          title={d.title} description={d.description} confirmLabel={d.label} tone={d.danger ? 'danger' : 'primary'} reason={d.reason} />
      )}
    </>
  );
}
