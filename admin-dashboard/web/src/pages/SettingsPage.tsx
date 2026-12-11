import { useEffect, useId, useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useMutation } from '../hooks/useApi';
import { fmtDateTime, fmtRelative } from '../lib/format';
import { useAuth } from '../auth/AuthContext';
import { Badge, Button, Card, CardHeader, Field, Input, Select } from '../components/ui/primitives';
import { PageHeader } from '../components/ui/Layout';
import { ErrorState, PageLoading } from '../components/ui/States';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';

interface Setting { key: string; label: string; unit: string | null; group: string; help: string; value: string | null; updated_at: string | null; updated_by_name: string | null }
interface IntegrationKey { id: number; name: string; scope: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null; created_by_name: string | null }

function ProfileCard() {
  const { staff, refreshStaff } = useAuth();
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState(staff?.name ?? '');
  const [err, setErr] = useState<string | null>(null);
  const { run, loading, error } = useMutation((n: string) => api('/account/profile', { method: 'PATCH', body: { name: n } }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v = name.trim();
    if (v.length < 2) { setErr('Enter your name (at least 2 characters).'); return; }
    setErr(null);
    try { await run(v); await refreshStaff(); toast.success('Profile updated'); } catch { /* shown */ }
  };
  if (!staff) return null;
  return (
    <Card>
      <CardHeader title="Your profile" description="Your email and role are managed by a Super Admin." />
      <form onSubmit={submit} noValidate className="space-y-4 px-5 pb-5">
        <Field label="Display name" htmlFor={id} error={err ?? error}>
          <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} invalid={!!(err ?? error)} />
        </Field>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Email</dt><dd className="text-slate-900">{staff.email}</dd></div>
          <div><dt className="text-slate-500">Role</dt><dd className="text-slate-900">{staff.roleLabel}</dd></div>
        </dl>
        <div className="flex justify-end"><Button type="submit" variant="primary" loading={loading} disabled={name.trim() === staff.name}>Save</Button></div>
      </form>
    </Card>
  );
}

function PlatformSettings({ items, canEdit, onSaved }: { items: Setting[]; canEdit: boolean; onSaved: () => void }) {
  const toast = useToast();
  const initial = Object.fromEntries(items.map((s) => [s.key, s.value ?? '']));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [confirmOpen, setConfirmOpen] = useState(false);
  useEffect(() => { setValues(Object.fromEntries(items.map((s) => [s.key, s.value ?? '']))); }, [items]);
  const changed = items.filter((s) => (values[s.key] ?? '').trim() !== (s.value ?? ''));
  const groups = [...new Set(items.map((s) => s.group))];
  const { run, loading, error, setError } = useMutation((body: Record<string, string | null>) => api<{ changed: number }>('/settings', { method: 'PUT', body }));

  // Throws on failure so a confirm dialog stays open and shows the error.
  const persist = async () => {
    const r = await run(Object.fromEntries(changed.map((s) => [s.key, (values[s.key] ?? '').trim() || null])));
    toast.success(r.changed ? `${r.changed} setting${r.changed > 1 ? 's' : ''} saved` : 'Nothing changed');
    onSaved();
  };
  const save = async () => { try { await persist(); } catch { /* shown inline */ } };
  const commissionValue = (values.commission_percent ?? '').trim();
  const commissionInvalid = commissionValue !== '' && !(/^\d{1,2}(\.\d{1,2})?$/.test(commissionValue) && Number(commissionValue) <= 50);
  const commissionChanging = changed.some((s) => s.key === 'commission_percent');

  return (
    <Card>
      <CardHeader title="Platform settings" description={canEdit ? 'Changes are recorded in the audit log. A blank value means "not set". Nothing has a hidden default.' : 'Only a Super Admin can change these.'} />
      <form onSubmit={(e) => {
        e.preventDefault();
        if (commissionChanging && commissionInvalid) { setError('Commission must be a number from 0 to 50, with at most 2 decimals.'); return; }
        if (commissionChanging) setConfirmOpen(true); else void save();
      }} noValidate className="space-y-6 px-5 pb-5">
        {groups.map((g) => (
          <fieldset key={g} className="space-y-4">
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</legend>
            {items.filter((s) => s.group === g).map((s) => (
              <Field key={s.key} label={<>{s.label}{s.unit && <span className="text-slate-400"> ({s.unit})</span>}</>} htmlFor={`set-${s.key}`}
                hint={<>{s.help}{s.updated_at && <span className="block text-slate-400">Last changed by {s.updated_by_name ?? '—'}, {fmtDateTime(s.updated_at)}</span>}</>}>
                <Input id={`set-${s.key}`} value={values[s.key] ?? ''} disabled={!canEdit} placeholder="Not set"
                  inputMode={s.unit ? 'decimal' : undefined} className="sm:max-w-xs"
                  onChange={(e) => { setValues({ ...values, [s.key]: e.target.value }); setError(null); }} />
              </Field>
            ))}
          </fieldset>
        ))}
        {error && !confirmOpen && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
        {canEdit && (
          <div className="flex justify-end gap-2">
            {changed.length > 0 && <Button type="button" onClick={() => { setValues(initial); setError(null); }}>Discard</Button>}
            <Button type="submit" variant="primary" loading={loading} disabled={!changed.length}>Save {changed.length ? `(${changed.length})` : ''}</Button>
          </div>
        )}
      </form>
      <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Change platform commission?" confirmLabel="Save settings"
        description="The new rate applies to payments recorded from now on. Payments already recorded keep the rate they were recorded with, so past revenue does not change."
        onConfirm={persist} />
    </Card>
  );
}

function IntegrationKeys() {
  const toast = useToast();
  const { data, error, reload } = useApi<{ items: IntegrationKey[]; scopes: Record<string, string> }>('/settings/integration-keys');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('ai.ingest');
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<IntegrationKey | null>(null);
  const create = useMutation((body: unknown) => api<{ key: string }>('/settings/integration-keys', { method: 'POST', body }));
  const nameId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) { setNameErr('Give the key a name of at least 3 characters, e.g. "AI assistant – production".'); return; }
    setNameErr(null);
    try {
      const r = await create.run({ name: name.trim(), scope });
      setCreating(false);
      setRevealed({ name: name.trim(), key: r.key });
      setCopied(false);
      reload();
    } catch { /* shown */ }
  };

  return (
    <Card>
      <div id="integrations" className="scroll-mt-20" />
      <CardHeader title="Integration keys" description="Let another system send data to this dashboard. A key is shown once when created and only its hash is stored."
        actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => { setName(''); setScope('ai.ingest'); setNameErr(null); create.setError(null); setCreating(true); }}>New key</Button>} />
      {error ? <ErrorState error={error} onRetry={reload} compact /> : !data ? <p className="px-5 pb-5 text-sm text-slate-500">Loading…</p> : (
        <>
          {data.items.length === 0 ? <p className="px-5 pb-4 text-sm text-slate-500">No keys yet.</p> : (
            <ul className="divide-y divide-slate-100 border-y border-slate-100">
              {data.items.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <KeyRound className="size-4 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{k.name} {k.revoked_at && <Badge tone="red" className="ml-1">Revoked</Badge>}</p>
                    <p className="text-xs text-slate-500"><code>smk_{k.prefix}…</code> · {data.scopes[k.scope] ?? k.scope} · created by {k.created_by_name ?? '—'} {fmtRelative(k.created_at)} · {k.last_used_at ? `last used ${fmtRelative(k.last_used_at)}` : 'never used'}</p>
                  </div>
                  {!k.revoked_at && <Button size="sm" variant="danger-soft" onClick={() => setRevoking(k)}>Revoke</Button>}
                </li>
              ))}
            </ul>
          )}
          <details className="px-5 py-4 text-sm text-slate-600">
            <summary className="cursor-pointer font-medium text-slate-800">How the AI assistant sends conversations</summary>
            <div className="mt-3 space-y-2">
              <p>When the assistant is built, its backend sends a summary of each conversation (not the transcript):</p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{`POST /api/integrations/ai/conversations
Authorization: Bearer smk_…
Content-Type: application/json

{ "conversations": [{
    "id": "conv-8f2a",            // your id; re-sending updates it
    "startedAt": "2026-12-01T14:05:00Z",
    "endedAt": "2026-12-01T14:09:30Z",
    "outcome": "answered",        // answered | unresolved | escalated | failed
    "language": "hi",             // en | hi | mr | other
    "channel": "app",             // app | web | whatsapp | voice
    "topic": "Battery",
    "firstQuestion": "Car won't start",
    "messageCount": 6,
    "userId": 1042                // optional, customer id
}] }`}</pre>
              <p>Up to 500 conversations per call. Keys must only be used server-to-server; never put one in the mobile app.</p>
            </div>
          </details>
        </>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} locked={create.loading} size="sm" title="New integration key"
        footer={<><Button onClick={() => setCreating(false)} disabled={create.loading}>Cancel</Button><Button type="submit" form="new-key" variant="primary" loading={create.loading}>Create key</Button></>}>
        <form id="new-key" onSubmit={submit} noValidate className="space-y-4">
          <Field label="Name" htmlFor={nameId} error={nameErr} hint="Who or what will use it.">
            <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} invalid={!!nameErr} placeholder="AI assistant – production" />
          </Field>
          <Field label="Allowed to">
            <Select value={scope} onChange={(e) => setScope(e.target.value)}>
              {Object.entries(data?.scopes ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          {create.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{create.error}</p>}
        </form>
      </Modal>

      {revealed && (
        <Modal open onClose={() => setRevealed(null)} size="md" title={<span className="flex items-center gap-2"><KeyRound className="size-4 text-slate-500" />Key created</span>}
          footer={<Button variant="primary" onClick={() => setRevealed(null)}>I've stored it securely</Button>}>
          <div className="space-y-4 text-sm text-slate-600">
            <p>Copy the key for <span className="font-medium text-slate-900">{revealed.name}</span> into the other system's secret storage now.</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
              <code className="min-w-0 flex-1 select-all break-all font-mono text-xs text-slate-900" tabIndex={0}>{revealed.key}</code>
              <Button size="sm" icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                onClick={async () => { try { await navigator.clipboard.writeText(revealed.key); setCopied(true); } catch { /* select manually */ } }}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
            <p className="text-xs text-amber-700">This is the only time the key is shown. If it's lost, revoke it and create a new one.</p>
          </div>
        </Modal>
      )}

      <ConfirmDialog open={!!revoking} onClose={() => setRevoking(null)} tone="danger" confirmLabel="Revoke key" title={`Revoke "${revoking?.name ?? ''}"?`}
        description="Any system using this key will be rejected immediately. This can't be undone; create a new key if you need access again."
        onConfirm={async () => { await api(`/settings/integration-keys/${revoking!.id}/revoke`, { method: 'POST' }); toast.success('Key revoked', revoking!.name); reload(); }} />
    </Card>
  );
}

export default function SettingsPage() {
  const { can } = useAuth();
  const { data, error, reload } = useApi<{ items: Setting[]; warnings?: { code: string; message: string }[] }>('/settings');
  const manage = can('settings.manage');
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'System' }, { label: 'Settings' }]} title="Settings" />
      {data?.warnings?.map((w) => (
        <p key={w.code} className="mb-4 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="alert"><span className="font-semibold">Server setup warning.</span> {w.message}</p>
      ))}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <ProfileCard />
          {manage && <IntegrationKeys />}
        </div>
        {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : !data ? <PageLoading /> : <PlatformSettings items={data.items} canEdit={manage} onSaved={reload} />}
      </div>
    </>
  );
}
