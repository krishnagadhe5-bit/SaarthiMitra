import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Check, Eye, EyeOff, LogOut } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, Field, Input, cx } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { useToast } from '../../components/ui/Toast';
import { AuthShell } from './AuthShell';

function ChangePasswordForm({ forced, onDone }: { forced: boolean; onDone: () => void }) {
  const { refreshStaff } = useAuth();
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rules = [
    { ok: pw.length >= 10, label: 'At least 10 characters' },
    { ok: /[A-Za-z]/.test(pw) && /\d/.test(pw), label: 'Letters and numbers' },
    { ok: pw.length > 0 && pw !== current, label: 'Different from the current password' },
    { ok: pw.length > 0 && pw === confirm, label: 'Passwords match' },
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) { setError(forced ? 'Enter the temporary password you signed in with.' : 'Enter your current password.'); return; }
    if (!rules.every((r) => r.ok)) { setError('Please meet all the password requirements.'); return; }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: current, newPassword: pw } });
      await refreshStaff();
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const eye = (
    <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide passwords' : 'Show passwords'}
      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-600">
      {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label={forced ? 'Temporary password' : 'Current password'} htmlFor="cur">
        <div className="relative">
          <Input id="cur" type={show ? 'text' : 'password'} autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} className="pr-10" />
          {eye}
        </div>
      </Field>
      <Field label="New password" htmlFor="pw">
        <Input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      <Field label="Confirm new password" htmlFor="pw2">
        <Input id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <ul className="space-y-1">
        {rules.map((r) => (
          <li key={r.label} className={cx('flex items-center gap-2 text-xs', r.ok ? 'text-emerald-700' : 'text-slate-500')}>
            <Check className={cx('size-3.5', r.ok ? 'opacity-100' : 'opacity-30')} /> {r.label}
          </li>
        ))}
      </ul>
      {error && <p className="flex gap-2 text-sm text-red-700" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}
      <Button type="submit" variant="primary" loading={busy} className={forced ? 'h-10 w-full' : undefined}>Update password</Button>
    </form>
  );
}

/** Shown instead of the whole app while a temporary password is in use. The API blocks everything else too. */
export function ForcedPasswordChange() {
  const { staff, logout } = useAuth();
  const toast = useToast();
  return (
    <AuthShell>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Set your password</h2>
      <p className="mt-1.5 text-sm text-slate-500">
        Welcome{staff ? `, ${staff.name.split(' ')[0]}` : ''}. You signed in with a temporary password. Choose your own to continue.
      </p>
      <div className="mt-6"><ChangePasswordForm forced onDone={() => toast.success('Password updated', 'Welcome to SaarthiMitra Admin.')} /></div>
      <button onClick={() => void logout()} className="mt-6 flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <LogOut className="size-3.5" /> Sign out instead
      </button>
    </AuthShell>
  );
}

export default function ChangePasswordPage() {
  const toast = useToast();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Account' }, { label: 'Change password' }]} title="Change password"
        description="Your other sessions are signed out; this one stays signed in." />
      <Card className="max-w-lg p-6">
        <ChangePasswordForm forced={false} onDone={() => { toast.success('Password updated', 'Other sessions have been signed out.'); navigate('/'); }} />
      </Card>
    </>
  );
}
