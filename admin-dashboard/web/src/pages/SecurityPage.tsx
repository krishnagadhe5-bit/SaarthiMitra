import { useState } from 'react';
import { CheckCircle2, KeyRound, Laptop, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { fmtDateTime, fmtRelative } from '../lib/format';
import { Badge, Button, ButtonLink, Card, CardHeader } from '../components/ui/primitives';
import { PageHeader } from '../components/ui/Layout';
import { ErrorState } from '../components/ui/States';
import { ConfirmDialog } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';

interface Session { id: string; current: boolean; remember: boolean; created_at: string; last_seen_at: string; expires_at: string; ip: string | null; user_agent: string | null }
interface Login { id: number; success: number; reason: string | null; ip: string | null; user_agent: string | null; created_at: string }

/** A short, human description of a user-agent string. Best effort only. */
function device(ua: string | null) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /HeadlessChrome/.test(ua) ? 'Headless Chrome' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}
const REASON: Record<string, string> = { bad_password: 'Wrong password', bad_password_locked: 'Wrong password, account locked', unknown_email: 'Unknown email', locked: 'Account locked', disabled: 'Account disabled' };

export default function SecurityPage() {
  const toast = useToast();
  const sessions = useApi<{ items: Session[] }>('/account/sessions');
  const logins = useApi<{ items: Login[] }>('/account/logins');
  const [revoke, setRevoke] = useState<Session | null>(null);
  const [revokeAll, setRevokeAll] = useState(false);
  const others = sessions.data?.items.filter((s) => !s.current).length ?? 0;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'System' }, { label: 'Security' }]} title="Security" description="Your password, where you're signed in, and recent sign-in attempts."
        actions={<ButtonLink to="/account/password" icon={<KeyRound className="size-4" />}>Change password</ButtonLink>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Active sessions" description="Sign out anywhere you don't recognise, then change your password."
            actions={others > 0 && <Button size="sm" variant="danger-soft" onClick={() => setRevokeAll(true)}>Sign out all others</Button>} />
          {sessions.error ? <ErrorState error={sessions.error} onRetry={sessions.reload} compact /> : !sessions.data ? <p className="px-5 pb-5 text-sm text-slate-500">Loading…</p> : (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {sessions.data.items.map((s) => (
                <li key={s.id} className="flex items-start gap-3 px-5 py-3">
                  <Laptop className="mt-0.5 size-4 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium text-slate-900">{device(s.user_agent)} {s.current && <Badge tone="green" className="ml-1">This device</Badge>}</p>
                    <p className="text-xs text-slate-500">{s.ip ?? 'Unknown IP'} · active {fmtRelative(s.last_seen_at)} · signed in {fmtDateTime(s.created_at)}</p>
                    <p className="text-xs text-slate-400">{s.remember ? 'Remembered' : 'Expires'} until {fmtDateTime(s.expires_at)}</p>
                  </div>
                  {!s.current && <Button size="sm" variant="ghost" onClick={() => setRevoke(s)}>Sign out</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent sign-in attempts" description="Last 50 attempts for your account" />
          {logins.error ? <ErrorState error={logins.error} onRetry={logins.reload} compact /> : !logins.data ? <p className="px-5 pb-5 text-sm text-slate-500">Loading…</p> : (
            <ul className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
              {logins.data.items.map((l) => (
                <li key={l.id} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                  {l.success ? <CheckCircle2 className="mt-0.5 size-4 text-emerald-600" aria-label="Succeeded" /> : <XCircle className="mt-0.5 size-4 text-red-600" aria-label="Failed" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-800">{l.success ? 'Signed in' : REASON[l.reason ?? ''] ?? 'Failed'} · {device(l.user_agent)}</p>
                    <p className="text-xs text-slate-500">{l.ip ?? 'Unknown IP'} · {fmtDateTime(l.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ConfirmDialog open={!!revoke} onClose={() => setRevoke(null)} title="Sign out this session?" confirmLabel="Sign out" tone="danger"
        description={revoke ? `${device(revoke.user_agent)} (${revoke.ip ?? 'unknown IP'}) will be signed out immediately.` : ''}
        onConfirm={async () => { await api(`/account/sessions/${revoke!.id}/revoke`, { method: 'POST' }); toast.success('Session signed out'); sessions.reload(); }} />
      <ConfirmDialog open={revokeAll} onClose={() => setRevokeAll(false)} title={`Sign out ${others} other session${others === 1 ? '' : 's'}?`} confirmLabel="Sign out others" tone="danger"
        description="Every device except this one is signed out immediately."
        onConfirm={async () => { const r = await api<{ revoked: number }>('/account/sessions/revoke-others', { method: 'POST' }); toast.success(`Signed out ${r.revoked} session${r.revoked === 1 ? '' : 's'}`); sessions.reload(); }} />
    </>
  );
}
