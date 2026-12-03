import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, Eye, EyeOff } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Field, Input, cx } from '../../components/ui/primitives';
import { AuthShell } from './AuthShell';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rules = [
    { ok: pw.length >= 10, label: 'At least 10 characters' },
    { ok: /[A-Za-z]/.test(pw) && /\d/.test(pw), label: 'Letters and numbers' },
    { ok: pw.length > 0 && pw === confirm, label: 'Passwords match' },
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rules.every((r) => r.ok)) { setError('Please meet all the password requirements.'); return; }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password: pw } });
      navigate('/login?reset=1', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  };

  if (!token) {
    return (
      <AuthShell>
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Invalid reset link</h2>
        <p className="mt-2 text-sm text-slate-500">This link is missing its token. <Link to="/forgot-password" className="font-medium text-accent-600">Request a new link</Link>.</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Choose a new password</h2>
      <p className="mt-1.5 text-sm text-slate-500">You'll be signed out of all other sessions.</p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <Field label="New password" htmlFor="pw">
          <div className="relative">
            <Input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className="pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-600">
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <Field label="Confirm password" htmlFor="pw2">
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
        <Button type="submit" variant="primary" loading={busy} className="h-10 w-full">Update password</Button>
      </form>
    </AuthShell>
  );
}
