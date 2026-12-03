import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Info } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Button, Field, Input } from '../../components/ui/primitives';
import { AuthShell } from './AuthShell';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Only allow same-app relative redirects. */
const safeNext = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/login') ? n : '/');

export default function LoginPage() {
  const { login, status, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'authenticated') return <Navigate to={safeNext(params.get('next'))} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!email.trim()) errs.email = 'Enter your work email.';
    else if (!EMAIL_RE.test(email.trim())) errs.email = 'Enter a valid email address.';
    if (!password) errs.password = 'Enter your password.';
    setErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await login(email.trim(), password, remember);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setFormError((err as Error).message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
      <p className="mt-1.5 text-sm text-slate-500">Use your SaarthiMitra staff account.</p>

      {sessionExpired && !formError && (
        <div className="mt-6 flex gap-2 rounded-lg bg-sky-50 p-3 text-sm text-sky-800 ring-1 ring-sky-200" role="status">
          <Info className="mt-0.5 size-4 shrink-0" /> Your session ended. Please sign in again.
        </div>
      )}
      {params.get('reset') === '1' && !formError && (
        <div className="mt-6 flex gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200" role="status">
          <Info className="mt-0.5 size-4 shrink-0" /> Password updated. Sign in with your new password.
        </div>
      )}
      {formError && (
        <div className="mt-6 flex gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200" role="alert">
          <AlertCircle className="mt-0.5 size-4 shrink-0" /> {formError}
        </div>
      )}

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <Field label="Work email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="username" autoFocus value={email} invalid={!!errors.email}
            onChange={(e) => setEmail(e.target.value)} placeholder="name@saarthimitra.com" />
        </Field>
        <Field label={<span className="flex items-center justify-between"><span>Password</span>
          <Link to="/forgot-password" className="text-xs font-medium text-accent-600 hover:text-accent-700">Forgot password?</Link></span>}
          htmlFor="password" error={errors.password}>
          <div className="relative">
            <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} invalid={!!errors.password}
              onChange={(e) => setPassword(e.target.value)} className="pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-600">
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
            className="size-4 rounded border-slate-300 text-slate-900 focus:ring-accent-500" />
          Keep me signed in for 30 days
        </label>
        <Button type="submit" variant="primary" loading={busy} className="h-10 w-full">Sign in</Button>
      </form>
      <p className="mt-6 text-xs leading-relaxed text-slate-400">
        Don't use “keep me signed in” on shared computers. Accounts lock for 15 minutes after 5 failed attempts.
      </p>
    </AuthShell>
  );
}
