import { useEffect, useId, useState, type FormEvent } from 'react';
import { Lock, UserCog, UserPlus } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi, useMutation } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { fmtDate, fmtRelative } from '../../lib/format';
import type { RolesResponse, StaffMember } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Avatar, Badge, Button, Card, Field, Input, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { DataTable, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { TempPasswordDialog } from './TempPasswordDialog';

const KEYS = ['q', 'role', 'status'] as const;

export function StaffStatus({ s }: { s: Pick<StaffMember, 'status' | 'locked' | 'must_change_password'> }) {
  if (s.status === 'disabled') return <Badge tone="neutral">Disabled</Badge>;
  if (s.locked) return <Badge tone="red" icon={<Lock className="size-3" />}>Locked</Badge>;
  if (s.must_change_password) return <Badge tone="amber">Password change pending</Badge>;
  return <Badge tone="green">Active</Badge>;
}

export default function StaffListPage() {
  const { staff: me } = useAuth();
  const { values, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<{ items: StaffMember[] }>(`/staff${qs(values)}`);
  const roles = useApi<RolesResponse>('/staff/roles');
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<{ password: string; name: string; email: string } | null>(null);

  const columns: Column<StaffMember>[] = [
    {
      key: 'name', header: 'Staff member', cell: (s) => (
        <div className="flex items-center gap-3">
          <Avatar name={s.name} />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{s.name}{s.id === me?.id && <span className="ml-1.5 text-xs font-normal text-slate-400">(you)</span>}</p>
            <p className="truncate text-xs text-slate-500">{s.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Role', cell: (s) => <span className="text-slate-700">{s.roleLabel}</span> },
    { key: 'login', header: 'Last sign-in', hideBelow: 'md', cell: (s) => <span className="text-xs text-slate-500">{s.last_login_at ? fmtRelative(s.last_login_at) : 'Never'}</span> },
    { key: 'created', header: 'Added', hideBelow: 'lg', cell: (s) => <span className="text-xs text-slate-500">{fmtDate(s.created_at)}</span> },
    { key: 'status', header: 'Status', cell: (s) => <StaffStatus s={s} /> },
  ];

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Team Management' }, { label: 'Staff' }]} title="Staff"
        description="Admin dashboard accounts. Each person gets their own sign-in and a single role."
        actions={<Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)} disabled={!roles.data}>Add staff member</Button>} />
      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search name or email" className="sm:w-72" />
          <Select value={values.role} onChange={(e) => set({ role: e.target.value })} aria-label="Role" className="sm:w-56">
            <option value="">All roles</option>
            {roles.data?.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
          <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-40">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={4} />
          : data.items.length === 0 ? <EmptyState icon={<UserCog className="size-5" />} title="No staff match these filters" action={<Button size="sm" onClick={clear}>Clear filters</Button>} />
          : <DataTable columns={columns} rows={data.items} rowKey={(s) => s.id} rowHref={(s) => `/team/staff/${s.id}`} dim={loading} caption="Staff" />}
      </Card>

      {roles.data && (
        <CreateStaffDialog open={creating} onClose={() => setCreating(false)} roles={roles.data}
          onCreated={(r) => { setIssued(r); reload(); }} />
      )}
      <TempPasswordDialog value={issued?.password ?? null} name={issued?.name ?? ''} email={issued?.email ?? ''} onClose={() => setIssued(null)} />
    </>
  );
}

function CreateStaffDialog({ open, onClose, roles, onCreated }: {
  open: boolean; onClose: () => void; roles: RolesResponse; onCreated: (r: { password: string; name: string; email: string }) => void;
}) {
  const toast = useToast();
  const ids = { name: useId(), email: useId() };
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, loading, error, setError } = useMutation((body: unknown) => api<{ id: number; temporaryPassword: string }>('/staff', { method: 'POST', body }));
  useEffect(() => { if (open) { setName(''); setEmail(''); setRole(''); setErrors({}); setError(null); } }, [open, setError]);
  const roleInfo = roles.roles.find((r) => r.id === role);

  const validate = () => {
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Enter their full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Enter a valid email address.';
    if (!role) errs.role = 'Choose a role.';
    return errs;
  };
  // After a failed submit, re-check as fields change so fixed errors disappear.
  const shownErrors = Object.keys(errors).length > 0;
  useEffect(() => { if (shownErrors) setErrors(validate()); }, [name, email, role]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await run({ name: name.trim(), email: email.trim(), role });
      toast.success('Staff account created', name.trim());
      onClose();
      onCreated({ password: r.temporaryPassword, name: name.trim(), email: email.trim().toLowerCase() });
    } catch { /* inline */ }
  };

  return (
    <Modal open={open} onClose={onClose} locked={loading} title="Add staff member"
      description="They'll get a temporary password to change on first sign-in."
      footer={<><Button onClick={onClose} disabled={loading}>Cancel</Button><Button type="submit" form="create-staff" variant="primary" loading={loading}>Create account</Button></>}>
      <form id="create-staff" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Full name" htmlFor={ids.name} error={errors.name}>
          <Input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} invalid={!!errors.name} autoComplete="off" />
        </Field>
        <Field label="Work email" htmlFor={ids.email} error={errors.email}>
          <Input id={ids.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} invalid={!!errors.email} autoComplete="off" />
        </Field>
        <Field label="Role" error={errors.role} hint={roleInfo ? `${roleInfo.description} · ${roleInfo.permissions.length} permissions` : undefined}>
          <Select value={role} onChange={(e) => setRole(e.target.value)} aria-invalid={!!errors.role || undefined}>
            <option value="">Choose a role…</option>
            {roles.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
        </Field>
        {role === 'super_admin' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">Super Admins have every permission, including managing other staff.</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
