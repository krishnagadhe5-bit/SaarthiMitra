import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, AlertCircle, MailCheck, TriangleAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui/primitives';
import { AuthShell } from './AuthShell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { emailDelivery: string }>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    setBusy(true);
    setError(null);
    setFormError(null);
    try {
      setDone(await api<{ emailDelivery: string }>('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } }));
    } catch (err) {
      setFormError((err as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <AuthShell>
      <Link to="/login" className="mb-6 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Reset your password</h2>
      {done ? (
        <div className="mt-6 space-y-4">
          {done.emailDelivery === 'not_configured' ? (
            <div className="flex gap-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <p><span className="font-semibold">No email was sent.</span> Email delivery isn't set up for this site, so no reset link exists. Ask another Super Admin to reset your password, or ask whoever runs the server to run <code>npm run create-admin -- --reset-password --email your@email</code>.</p>
            </div>
          ) : (
            <div className="flex gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800 ring-1 ring-emerald-200" role="status">
              <MailCheck className="mt-0.5 size-4 shrink-0" />
              <p>If <span className="font-medium">{email.trim()}</span> belongs to an active staff account, a reset link has been issued. It expires in 30 minutes.</p>
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="mt-1.5 text-sm text-slate-500">Enter your staff email and we'll issue a single-use reset link if email delivery is set up for this site.</p>
          <form onSubmit={submit} noValidate className="mt-6 space-y-4">
            <Field label="Work email" htmlFor="email" error={error}>
              <Input id="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!error} />
            </Field>
            {formError && (
              <p className="flex gap-2 text-sm text-red-700" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" />{formError}</p>
            )}
            <Button type="submit" variant="primary" loading={busy} className="h-10 w-full">Send reset link</Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
