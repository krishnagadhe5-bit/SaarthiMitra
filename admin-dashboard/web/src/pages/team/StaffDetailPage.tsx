import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, LockOpen, ShieldOff, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import type { RolesResponse, StaffMember } from '../../lib/types';
import { Avatar, Badge, Button, Card, CardHeader, DescriptionList, Field, Select } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { EmptyState, ErrorState, PageLoading } from '../../components/ui/States';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { StaffStatus } from './StaffListPage';
import { TempPasswordDialog } from './TempPasswordDialog';

interface Detail {
  staff: StaffMember;
  logins: { id: number; success: number; reason: string | null; ip: string | null; user_agent: string | null; created_at: string }[];
  actions: { id: number; action: string; summary: string; created_at: string }[];
  activeSessions: number;
  isSelf: boolean;
}

const LOGIN_REASON: Record<string, string> = {
  bad_password: 'Wrong password', bad_password_locked: 'Wrong password (account locked)', locked: 'Account locked', disabled: 'Account disabled',
};

function browser(ua: string | null) {
  if (!ua) return '—';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /node/i.test(ua) ? 'Script / API' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}

type Action = { kind: 'role'; role: string } | { kind: 'disable' } | { kind: 'enable' } | { kind: 'reset' } | { kind: 'unlock' };

export default function StaffDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, reload } = useApi<Detail>(`/staff/${id}`);
  const roles = useApi<RolesResponse>('/staff/roles');
  const [action, setAction] = useState<Action | null>(null);
  const [issued, setIssued] = useState<string | null>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const s = data.staff;
  const roleLabel = (r: string) => roles.data?.roles.find((x) => x.id === r)?.label ?? r;

  const run = async (reason: string) => {
    if (!action) return;
    if (action.kind === 'role') { await api(`/staff/${s.id}`, { method: 'PATCH', body: { role: action.role } }); toast.success('Role changed', `${s.name} is now ${roleLabel(action.role)}`); }
    if (action.kind === 'disable') { await api(`/staff/${s.id}`, { method: 'PATCH', body: { status: 'disabled' } }); toast.success('Account disabled', s.name); }
    if (action.kind === 'enable') { await api(`/staff/${s.id}`, { method: 'PATCH', body: { status: 'active' } }); toast.success('Account re-enabled', s.name); }
    if (action.kind === 'unlock') { await api(`/staff/${s.id}/unlock`, { method: 'POST' }); toast.success('Account unlocked', s.name); }
    if (action.kind === 'reset') { const r = await api<{ temporaryPassword: string }>(`/staff/${s.id}/reset-password`, { method: 'POST' }); setIssued(r.temporaryPassword); }
    void reason;
    reload();
  };

  const dialog: Record<Action['kind'], { title: string; description: string; confirm: string; tone: 'danger' | 'primary' }> = {
    role: { title: `Change role to ${action?.kind === 'role' ? roleLabel(action.role) : ''}?`, description: `${s.name}'s permissions change on their next action. They stay signed in.`, confirm: 'Change role', tone: 'primary' },
    disable: { title: `Disable ${s.name}?`, description: `They are signed out of every session immediately and can't sign in until re-enabled. Their history is kept.`, confirm: 'Disable account', tone: 'danger' },
    enable: { title: `Re-enable ${s.name}?`, description: 'They will be able to sign in again with their current password.', confirm: 'Re-enable', tone: 'primary' },
    reset: { title: `Issue a temporary password?`, description: `${s.name}'s current password stops working and every session ends. You'll see the new temporary password once.`, confirm: 'Issue password', tone: 'danger' },
    unlock: { title: `Unlock ${s.name}?`, description: 'Clears the failed sign-in lockout so they can try again now.', confirm: 'Unlock', tone: 'primary' },
  };
  const d = action ? dialog[action.kind] : null;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Team Management' }, { label: 'Staff', to: '/team/staff' }, { label: s.name }]}
        title={<span className="flex items-center gap-3"><Avatar name={s.name} className="size-10 text-sm" />{s.name}</span>}
        description={s.email} actions={<StaffStatus s={s} />} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Account" />
            <DescriptionList className="px-5 pb-5" items={[
              { label: 'Role', value: s.roleLabel },
              { label: 'Last sign-in', value: s.last_login_at ? fmtDateTime(s.last_login_at) : 'Never' },
              { label: 'Active sessions', value: <span className="tabular">{data.activeSessions}</span> },
              { label: 'Added', value: fmtDateTime(s.created_at) },
              ...(s.locked ? [{ label: 'Locked until', value: fmtDateTime(s.locked_until) }] : []),
            ]} />
          </Card>

          <Card>
            <CardHeader title="Manage" />
            {data.isSelf ? (
              <p className="px-5 pb-5 text-sm text-slate-500">You can't change your own role or status. Use <span className="font-medium text-slate-700">Change password</span> in the account menu for your password.</p>
            ) : (
              <div className="space-y-4 px-5 pb-5">
                <Field label="Role">
                  <Select value={s.role} disabled={!roles.data} onChange={(e) => setAction({ kind: 'role', role: e.target.value })}>
                    {roles.data?.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </Select>
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={() => setAction({ kind: 'reset' })}>Reset password</Button>
                  {s.locked && <Button size="sm" icon={<LockOpen className="size-3.5" />} onClick={() => setAction({ kind: 'unlock' })}>Unlock</Button>}
                  {s.status === 'active'
                    ? <Button size="sm" variant="danger-soft" icon={<ShieldOff className="size-3.5" />} onClick={() => setAction({ kind: 'disable' })}>Disable</Button>
                    : <Button size="sm" icon={<ShieldCheck className="size-3.5" />} onClick={() => setAction({ kind: 'enable' })}>Re-enable</Button>}
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Sign-in history" description="Last 50 attempts" />
            {data.logins.length === 0 ? <EmptyState title="No sign-ins yet" /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-y border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th scope="col" className="px-5 py-2 font-medium">Result</th><th scope="col" className="px-4 py-2 font-medium">When</th>
                    <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">Device</th><th scope="col" className="hidden px-5 py-2 font-medium md:table-cell">IP</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.logins.map((l) => (
                      <tr key={l.id}>
                        <td className="px-5 py-2.5">{l.success
                          ? <span className="flex items-center gap-1.5 text-emerald-700"><CheckCircle2 className="size-3.5" />Signed in</span>
                          : <span className="flex items-center gap-1.5 text-red-700"><XCircle className="size-3.5" />{LOGIN_REASON[l.reason ?? ''] ?? 'Failed'}</span>}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-600" title={fmtDateTime(l.created_at)}>{fmtRelative(l.created_at)}</td>
                        <td className="hidden px-4 py-2.5 text-xs text-slate-600 sm:table-cell">{browser(l.user_agent)}</td>
                        <td className="hidden px-5 py-2.5 text-xs text-slate-500 tabular md:table-cell">{l.ip ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Recent actions" description="From the audit log" />
            {data.actions.length === 0 ? <EmptyState title="No recorded actions" /> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {data.actions.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-3 px-5 py-2.5">
                    <div className="min-w-0"><p className="text-sm text-slate-800">{a.summary}</p><Badge className="mt-1">{a.action}</Badge></div>
                    <span className="shrink-0 text-xs text-slate-400" title={fmtDateTime(a.created_at)}>{fmtRelative(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {d && <ConfirmDialog open onClose={() => setAction(null)} title={d.title} description={d.description} confirmLabel={d.confirm} tone={d.tone} onConfirm={run} />}
      <TempPasswordDialog value={issued} name={s.name} email={s.email} onClose={() => setIssued(null)} />
    </>
  );
}
