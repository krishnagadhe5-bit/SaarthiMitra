import { useEffect, useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertOctagon, Bell, Info, Megaphone, Send, Users, Wrench, X } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced, useMutation } from '../../hooks/useApi';
import { fmtNumber } from '../../lib/format';
import type { AudienceInput, AudiencePreview, NotificationKind, Paged, UserRow } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Avatar, Button, Card, CardHeader, Field, Input, Select, Textarea, cx } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';

const AUDIENCES: { value: string; label: string; needs?: 'city' | 'users' }[] = [
  { value: 'all_users', label: 'All active customers' },
  { value: 'city_users', label: 'Customers in a city', needs: 'city' },
  { value: 'users_active_requests', label: 'Customers with an active request' },
  { value: 'specific_users', label: 'Specific customers', needs: 'users' },
  { value: 'all_mechanics', label: 'All verified mechanics' },
  { value: 'city_mechanics', label: 'Verified mechanics in a city', needs: 'city' },
  { value: 'online_mechanics', label: 'Mechanics online now' },
  { value: 'everyone', label: 'All customers and verified mechanics' },
];

const KINDS: { value: NotificationKind; label: string; description: string; icon: typeof Bell }[] = [
  { value: 'general', label: 'General', description: 'Announcements, tips, app updates', icon: Megaphone },
  { value: 'service', label: 'Service', description: 'Delays, coverage changes, maintenance', icon: Wrench },
  { value: 'emergency', label: 'Emergency', description: 'Safety alerts: floods, road closures', icon: AlertOctagon },
];

export default function ComposePage() {
  const { can, meta } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const ids = { title: useId(), body: useId(), city: useId(), search: useId() };
  const canEmergency = can('notifications.emergency');
  const [kind, setKind] = useState<NotificationKind>('general');
  const [audienceType, setAudienceType] = useState('all_users');
  const [city, setCity] = useState('');
  const [picked, setPicked] = useState<{ id: number; name: string }[]>([]);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<{ data?: AudiencePreview; error?: string; loading: boolean }>({ loading: false });

  const needs = AUDIENCES.find((a) => a.value === audienceType)?.needs;
  const audience: AudienceInput = { type: audienceType, ...(needs === 'city' ? { city: city.trim() } : {}), ...(needs === 'users' ? { userIds: picked.map((p) => p.id) } : {}) };
  const audienceKey = useDebounced(JSON.stringify(audience), 350);
  const cities = useApi<Paged<UserRow>>(can('users.view') ? '/users?pageSize=1' : null);
  const q = useDebounced(search.trim(), 250);
  const results = useApi<Paged<UserRow>>(needs === 'users' && q.length >= 2 ? `/users${qs({ q, pageSize: 6 })}` : null);

  // Live recipient count, from the same resolver the send endpoint uses.
  useEffect(() => {
    const a = JSON.parse(audienceKey) as AudienceInput;
    if ((a.type.startsWith('city_') && !a.city) || (a.type === 'specific_users' && !a.userIds?.length)) {
      setPreview({ loading: false });
      return;
    }
    const ac = new AbortController();
    setPreview((p) => ({ ...p, loading: true, error: undefined }));
    api<AudiencePreview>('/notifications/preview', { method: 'POST', body: { audience: a }, signal: ac.signal })
      .then((data) => setPreview({ data, loading: false }))
      .catch((e) => { if ((e as Error).name !== 'AbortError') setPreview({ error: (e as Error).message, loading: false }); });
    return () => ac.abort();
  }, [audienceKey]);

  const send = useMutation(() => api<{ id: number; recipientCount: number; delivery: string }>('/notifications', { method: 'POST', body: { kind, title: title.trim(), body: body.trim(), audience } }));

  const validate = () => {
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = 'At least 3 characters.';
    if (body.trim().length < 10) errs.body = 'At least 10 characters.';
    if (needs === 'city' && !city.trim()) errs.city = 'Enter a city.';
    if (needs === 'users' && !picked.length) errs.users = 'Choose at least one customer.';
    if (!errs.city && !errs.users && preview.data && preview.data.total === 0) errs.audience = 'This audience has no recipients.';
    if (preview.error) errs.audience = preview.error;
    return errs;
  };
  // After a failed submit, re-check as fields change so fixed errors disappear.
  const shownErrors = Object.keys(errors).length > 0;
  useEffect(() => { if (shownErrors) setErrors(validate()); }, [title, body, city, picked, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  const review = (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (!Object.keys(errs).length) { send.setError(null); setConfirming(true); }
  };

  const confirmSend = async () => {
    try {
      const r = await send.run();
      setConfirming(false);
      toast.success(r.delivery === 'in_app' ? 'Notification added to the apps' : 'Notification queued',
        `${fmtNumber(r.recipientCount)} recipients${r.delivery === 'in_app' ? ' · in their in-app lists (no push notification)' : ''}`);
      navigate(`/notifications/history/${r.id}`);
    } catch { /* shown in dialog */ }
  };

  const providerOn = meta?.integrations.pushProvider;
  const KindIcon = KINDS.find((k) => k.value === kind)!.icon;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Communication' }, { label: 'Notifications' }]} title="Send notification"
        description="Announcements to customers and mechanics." />

      {!providerOn && (
        <div className="mb-6 flex gap-3 rounded-xl bg-sky-50 p-4 text-sm text-sky-900 ring-1 ring-sky-200" role="note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">No push or SMS provider is connected.</span>{' '}
            Notifications are added to each recipient's in-app notification list, which they see when they open the app.
            Their phones do not show a push notification until a provider is connected.</p>
        </div>
      )}

      <form onSubmit={review} noValidate className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Type" />
            <div className="grid gap-2 px-5 pb-5 sm:grid-cols-3" role="radiogroup" aria-label="Notification type">
              {KINDS.map((k) => {
                const disabled = k.value === 'emergency' && !canEmergency;
                const sel = kind === k.value;
                return (
                  <button key={k.value} type="button" role="radio" aria-checked={sel} disabled={disabled} onClick={() => setKind(k.value)}
                    title={disabled ? 'Your role cannot send emergency announcements' : undefined}
                    className={cx('rounded-lg p-3 text-left ring-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      sel ? (k.value === 'emergency' ? 'bg-red-50 ring-2 ring-red-500' : 'bg-accent-50 ring-2 ring-accent-500') : 'ring-slate-200 hover:bg-slate-50')}>
                    <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                      <k.icon className={cx('size-4', k.value === 'emergency' ? 'text-red-600' : 'text-slate-500')} aria-hidden />{k.label}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">{disabled ? 'Not available for your role' : k.description}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title="Audience" />
            <div className="space-y-4 px-5 pb-5">
              <Field label="Send to" error={errors.audience}>
                <Select value={audienceType} onChange={(e) => { setAudienceType(e.target.value); setErrors({}); }}>
                  {AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </Select>
              </Field>
              {needs === 'city' && (
                <Field label="City" htmlFor={ids.city} error={errors.city}>
                  <Input id={ids.city} value={city} onChange={(e) => setCity(e.target.value)} list={`${ids.city}-list`} placeholder="e.g. Pune" invalid={!!errors.city} />
                  <datalist id={`${ids.city}-list`}>{cities.data?.filters?.cities.map((c) => <option key={c} value={c} />)}</datalist>
                </Field>
              )}
              {needs === 'users' && (
                <Field label="Customers" htmlFor={ids.search} error={errors.users} hint="Up to 500. Blocked and inactive customers are skipped.">
                  {picked.length > 0 && (
                    <ul className="mb-2 flex flex-wrap gap-1.5">
                      {picked.map((p) => (
                        <li key={p.id} className="flex items-center gap-1 rounded-md bg-slate-100 py-0.5 pl-2 pr-1 text-xs text-slate-700">
                          {p.name}
                          <button type="button" onClick={() => setPicked((all) => all.filter((x) => x.id !== p.id))} className="rounded p-0.5 hover:bg-slate-200" aria-label={`Remove ${p.name}`}><X className="size-3" /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Input id={ids.search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers by name or phone" autoComplete="off" />
                  {q.length >= 2 && results.data && (
                    <ul className="mt-1.5 max-h-52 overflow-y-auto rounded-lg ring-1 ring-slate-200">
                      {results.data.items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No customers match.</li>}
                      {results.data.items.map((u) => {
                        const already = picked.some((p) => p.id === u.id);
                        return (
                          <li key={u.id}>
                            <button type="button" disabled={already} onClick={() => { setPicked((all) => [...all, { id: u.id, name: u.name }]); setSearch(''); }}
                              className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50">
                              <Avatar name={u.name} className="size-7 text-[10px]" />
                              <span className="flex-1 text-sm text-slate-900">{u.name}</span>
                              <span className="text-xs text-slate-400">{already ? 'Added' : u.city ?? ''}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Field>
              )}
              <div className="flex items-center gap-4 rounded-lg bg-slate-50 px-4 py-3 text-sm" aria-live="polite">
                {preview.loading ? <span className="text-slate-500">Counting recipients…</span>
                  : preview.data ? (
                    <>
                      <span className="font-semibold text-slate-900 tabular">{fmtNumber(preview.data.total)} recipients</span>
                      <span className="flex items-center gap-1 text-slate-600"><Users className="size-3.5" />{fmtNumber(preview.data.users)} customers</span>
                      <span className="flex items-center gap-1 text-slate-600"><Wrench className="size-3.5" />{fmtNumber(preview.data.mechanics)} mechanics</span>
                      {preview.data.excluded > 0 && <span className="text-xs text-amber-700">{preview.data.excluded} skipped (inactive or blocked)</span>}
                    </>
                  ) : preview.error ? <span className="text-red-600">{preview.error}</span>
                  : <span className="text-slate-500">Complete the audience to see how many people it reaches.</span>}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Message" />
            <div className="space-y-4 px-5 pb-5">
              <Field label="Title" htmlFor={ids.title} error={errors.title} hint={`${title.length}/80`}>
                <Input id={ids.title} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} invalid={!!errors.title}
                  placeholder={kind === 'emergency' ? 'e.g. Flooding on the Mumbai–Pune Expressway' : 'e.g. Faster help in Nashik'} />
              </Field>
              <Field label="Message" htmlFor={ids.body} error={errors.body} hint={`${body.length}/500`}>
                <Textarea id={ids.body} value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} invalid={!!errors.body} className="min-h-28"
                  placeholder="Keep it short and actionable. Say what is happening and what people should do." />
              </Field>
            </div>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card>
            <CardHeader title="Preview" description="Approximate appearance on a phone" />
            <div className="px-5 pb-5">
              <div className="rounded-2xl bg-slate-100 p-3">
                <div className={cx('rounded-xl bg-white p-3 shadow-sm ring-1', kind === 'emergency' ? 'ring-red-300' : 'ring-slate-200')}>
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <KindIcon className={cx('size-3', kind === 'emergency' && 'text-red-600')} aria-hidden />SaarthiMitra · now
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 break-words">{title || 'Notification title'}</p>
                  <p className="mt-0.5 text-xs text-slate-600 break-words">{body || 'Your message will appear here.'}</p>
                </div>
              </div>
            </div>
          </Card>
          <Button type="submit" variant={kind === 'emergency' ? 'danger' : 'primary'} className="w-full" icon={<Send className="size-4" />}>
            Review and send
          </Button>
        </div>
      </form>

      <Modal open={confirming} onClose={() => setConfirming(false)} locked={send.loading} size="sm"
        title={kind === 'emergency' ? 'Send emergency announcement?' : 'Send this notification?'}
        footer={<>
          <Button onClick={() => setConfirming(false)} disabled={send.loading}>Back</Button>
          <Button variant={kind === 'emergency' ? 'danger' : 'primary'} loading={send.loading} onClick={confirmSend}>
            Send to {fmtNumber(preview.data?.total ?? 0)} recipients
          </Button>
        </>}>
        <div className="space-y-3 text-sm text-slate-600">
          <p><span className="font-medium text-slate-900">“{title.trim()}”</span> to <span className="font-medium text-slate-900">{preview.data?.label}</span>.</p>
          {kind === 'emergency' && <p className="rounded-lg bg-red-50 p-3 text-red-800 ring-1 ring-red-200">Emergency announcements are logged separately in the audit trail. Check that the information is accurate and confirmed.</p>}
          {!providerOn && <p>This will appear in the recipients' in-app lists. No push notification is sent until a provider is connected.</p>}
          {send.error && <p className="text-red-600" role="alert">{send.error}</p>}
        </div>
      </Modal>
    </>
  );
}
