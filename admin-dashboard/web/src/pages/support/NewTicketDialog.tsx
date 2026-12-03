import { useEffect, useId, useState, type FormEvent } from 'react';
import { Check, X } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced, useMutation } from '../../hooks/useApi';
import { fmtDate, REQUEST_STATUS_LABEL } from '../../lib/format';
import type { Paged, SupportMeta, TicketPriority, TicketType, UserDetail, UserRow } from '../../lib/types';
import { Modal } from '../../components/ui/Modal';
import { Avatar, Button, Field, Input, Select, Textarea, cx } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';

interface Preset { customer: { id: number; name: string }; requestId?: string }

/**
 * Staff log a ticket on a customer's behalf (phone, email, walk-in). Customers
 * can't raise tickets themselves until the customer app is connected.
 */
export function NewTicketDialog({ open, onClose, type: initialType, meta, preset, onCreated }: {
  open: boolean; onClose: () => void; type: TicketType; meta: SupportMeta; preset?: Preset; onCreated: (id: string, type: TicketType) => void;
}) {
  const toast = useToast();
  const ids = { subject: useId(), desc: useId(), search: useId() };
  const [type, setType] = useState<TicketType>(initialType);
  const [category, setCategory] = useState('');
  const [customer, setCustomer] = useState<Preset['customer'] | null>(preset?.customer ?? null);
  const [requestId, setRequestId] = useState(preset?.requestId ?? '');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('normal');
  const [channel, setChannel] = useState('phone');
  const [search, setSearch] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const q = useDebounced(search.trim(), 250);

  useEffect(() => {
    if (!open) return;
    setType(initialType); setCategory(''); setCustomer(preset?.customer ?? null); setRequestId(preset?.requestId ?? '');
    setSubject(''); setDescription(''); setPriority('normal'); setChannel('phone'); setSearch(''); setErrors({});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const results = useApi<Paged<UserRow>>(open && !customer && q.length >= 2 ? `/users${qs({ q, pageSize: 6 })}` : null);
  const detail = useApi<UserDetail>(open && customer ? `/users/${customer.id}` : null);
  const { run, loading, error } = useMutation((body: unknown) => api<{ id: string }>('/support/tickets', { method: 'POST', body }));

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!customer) errs.customer = 'Choose the customer this is about.';
    if (!category) errs.category = 'Choose a category.';
    if (subject.trim().length < 5) errs.subject = 'At least 5 characters.';
    if (description.trim().length < 10) errs.description = 'At least 10 characters.';
    return errs;
  };
  // After a failed submit, re-check as the user fixes fields so stale errors disappear.
  const shownErrors = Object.keys(errors).length > 0;
  useEffect(() => { if (shownErrors) setErrors(validate()); }, [customer, category, subject, description]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await run({ type, category, userId: customer!.id, requestId: requestId || undefined, subject: subject.trim(), description: description.trim(), priority, channel });
      toast.success(type === 'complaint' ? 'Complaint logged' : 'Ticket created', r.id);
      onClose();
      onCreated(r.id, type);
    } catch { /* shown below */ }
  };

  return (
    <Modal open={open} onClose={onClose} locked={loading} size="lg"
      title={type === 'complaint' ? 'Log a complaint' : 'New support ticket'}
      description="Record an issue a customer reported by phone, email or in person."
      footer={<>
        <Button onClick={onClose} disabled={loading}>Cancel</Button>
        <Button variant="primary" type="submit" form="new-ticket" loading={loading}>Create</Button>
      </>}>
      <form id="new-ticket" onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <Select value={type} onChange={(e) => { setType(e.target.value as TicketType); setCategory(''); }}>
              <option value="complaint">Complaint</option>
              <option value="support">Support request</option>
            </Select>
          </Field>
          <Field label="Category" error={errors.category}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-invalid={!!errors.category || undefined}>
              <option value="">Choose…</option>
              {Object.entries(meta.categories[type]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
        </div>

        <Field label="Customer" htmlFor={ids.search} error={errors.customer}>
          {customer ? (
            <div className="flex items-center gap-3 rounded-lg p-2.5 ring-1 ring-slate-200">
              <Avatar name={customer.name} />
              <span className="flex-1 text-sm font-medium text-slate-900">{customer.name} <span className="text-xs font-normal text-slate-400">ID {customer.id}</span></span>
              {!preset && <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => { setCustomer(null); setRequestId(''); }}>Change</Button>}
            </div>
          ) : (
            <div>
              <Input id={ids.search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, phone or email" invalid={!!errors.customer} autoComplete="off" />
              {q.length >= 2 && (
                <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-lg ring-1 ring-slate-200" role="listbox" aria-label="Matching customers">
                  {results.loading && !results.data ? <li className="px-3 py-2 text-sm text-slate-500">Searching…</li>
                    : results.error ? <li className="px-3 py-2 text-sm text-red-600">{results.error.message}</li>
                    : results.data?.items.length === 0 ? <li className="px-3 py-2 text-sm text-slate-500">No customers match “{q}”.</li>
                    : results.data?.items.map((u) => (
                      <li key={u.id}>
                        <button type="button" role="option" aria-selected={false} onClick={() => setCustomer({ id: u.id, name: u.name })}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
                          <Avatar name={u.name} className="size-7 text-[10px]" />
                          <span className="flex-1 text-sm text-slate-900">{u.name}</span>
                          <span className="text-xs text-slate-400 tabular">{u.phone} · {u.city ?? '—'}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}
        </Field>

        {customer && (
          <Field label={<>Related request <span className="text-slate-400">(optional)</span></>} hint="Linking the request lets the team see the mechanic and timeline.">
            <Select value={requestId} onChange={(e) => setRequestId(e.target.value)} disabled={!detail.data}>
              <option value="">{detail.data ? (detail.data.requests.length ? 'None' : 'This customer has no requests') : 'Loading requests…'}</option>
              {detail.data?.requests.map((r) => (
                <option key={r.id} value={r.id}>{r.id} · {r.category} · {REQUEST_STATUS_LABEL[r.status]} · {fmtDate(r.created_at)}</option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Subject" htmlFor={ids.subject} error={errors.subject}>
          <Input id={ids.subject} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} invalid={!!errors.subject}
            placeholder={type === 'complaint' ? 'e.g. Mechanic arrived 90 minutes late' : 'e.g. Unable to log in after changing phone'} />
        </Field>
        <Field label="What happened" htmlFor={ids.desc} error={errors.description}>
          <Textarea id={ids.desc} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} invalid={!!errors.description}
            placeholder="Summarise what the customer told you, including times and anything already tried." />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priority">
            <div className="flex gap-1.5" role="radiogroup" aria-label="Priority">
              {(['low', 'normal', 'high', 'urgent'] as const).map((p) => (
                <button key={p} type="button" role="radio" aria-checked={priority === p} onClick={() => setPriority(p)}
                  className={cx('flex h-9 flex-1 items-center justify-center gap-1 rounded-lg text-xs font-medium capitalize ring-1 ring-inset',
                    priority === p ? 'bg-slate-900 text-white ring-slate-900' : 'text-slate-600 ring-slate-300 hover:bg-slate-50')}>
                  {priority === p && <Check className="size-3" />}{p}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Received via">
            <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="phone">Phone call</option>
              <option value="email">Email</option>
              <option value="staff">In person / staff observed</option>
            </Select>
          </Field>
        </div>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
