import { useEffect, useId, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced, useMutation } from '../../hooks/useApi';
import { fmtDate, fmtINR } from '../../lib/format';
import { Modal } from '../../components/ui/Modal';
import { Badge, Button, Field, Input, Select, Textarea, cx } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { METHOD_LABEL, nowLocal } from './shared';

interface Payable { id: string; completed_at: string; city: string | null; category: string; customer_name: string; mechanic_name: string; is_demo: number;
  expected_paise: number | null; entered_by_staff: boolean; overdue: boolean; days_waiting: number }

export function RecordPaymentDialog({ open, onClose, commissionPercent, onDone }: {
  open: boolean; onClose: () => void; commissionPercent: number; onDone: () => void;
}) {
  const toast = useToast();
  const ids = { amount: useId(), ref: useId(), at: useId(), search: useId() };
  const [search, setSearch] = useState('');
  const [requestId, setRequestId] = useState('');
  const [chosen, setChosen] = useState<Payable | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [collectedBy, setCollectedBy] = useState<'platform' | 'mechanic'>('mechanic');
  const [status, setStatus] = useState<'success' | 'failed'>('success');
  const [reference, setReference] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [receivedAt, setReceivedAt] = useState(nowLocal());
  const [note, setNote] = useState('');
  const [mismatchReason, setMismatchReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const q = useDebounced(search.trim(), 250);
  const list = useApi<{ items: Payable[] }>(open ? `/finance/payable-requests${qs({ q })}` : null);
  const { run, loading, error, setError } = useMutation((body: unknown) => api<{ id: string }>('/finance/transactions', { method: 'POST', body }));

  useEffect(() => {
    if (!open) return;
    setSearch(''); setRequestId(''); setChosen(null); setAmount(''); setMethod('cash'); setCollectedBy('mechanic'); setStatus('success');
    setReference(''); setFailureReason(''); setReceivedAt(nowLocal()); setNote(''); setMismatchReason(''); setErrors({}); setError(null);
  }, [open, setError]);

  const expected = chosen?.expected_paise ?? null;
  const choose = (r: Payable) => {
    setRequestId(r.id); setChosen(r);
    // The mechanic's completion report already says what the job cost: start from that.
    setAmount(r.expected_paise != null ? (r.expected_paise / 100).toFixed(2) : '');
    setMismatchReason('');
  };
  const needsRef = method !== 'cash' && method !== 'other' && status === 'success';
  const paise = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount) * 100) : null;
  const differs = status === 'success' && expected != null && paise != null && paise !== expected;
  const commission = paise != null ? Math.round((paise * Math.round(commissionPercent * 100)) / 10000) : null;

  const validate = () => {
    const e: Record<string, string> = {};
    if (!requestId) e.request = 'Choose the completed request this payment is for.';
    if (!paise) e.amount = 'Enter an amount in rupees, e.g. 850 or 850.50.';
    if (differs && mismatchReason.trim().length < 5) e.mismatch = "Say why this is different from the mechanic's report (at least 5 characters).";
    if (needsRef && !reference.trim()) e.reference = 'Enter the UTR / approval code.';
    if (status === 'failed' && failureReason.trim().length < 3) e.failure = 'Say why the payment failed.';
    if (!receivedAt || new Date(receivedAt).getTime() > Date.now() + 5 * 60000) e.at = 'Choose a time that is not in the future.';
    return e;
  };
  const shown = Object.keys(errors).length > 0;
  useEffect(() => { if (shown) setErrors(validate()); }, [requestId, amount, reference, failureReason, receivedAt, method, status, mismatchReason]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await run({
        requestId, amount: amount.trim(), method, collectedBy, status, reference: reference.trim() || undefined,
        failureReason: status === 'failed' ? failureReason.trim() : undefined, receivedAt: new Date(receivedAt).toISOString(), note: note.trim() || undefined,
        mismatchReason: differs ? mismatchReason.trim() : undefined,
      });
      toast.success(status === 'success' ? 'Payment recorded' : 'Failed payment recorded', `${r.id} · ${requestId}`);
      onClose();
      onDone();
    } catch { /* inline */ }
  };

  return (
    <Modal open={open} onClose={onClose} locked={loading} size="lg" title="Record a payment"
      description="Enter a payment that was actually received, e.g. cash collected by the mechanic or a UPI transfer you can see in the bank statement."
      footer={<><Button onClick={onClose} disabled={loading}>Cancel</Button><Button type="submit" form="record-payment" variant="primary" loading={loading}>Record payment</Button></>}>
      <form id="record-payment" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Completed request" htmlFor={ids.search} error={errors.request} hint="Only completed requests without a recorded payment are listed.">
          <Input id={ids.search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search request ID, customer or mechanic" autoComplete="off" />
          <ul className="mt-1.5 max-h-48 overflow-y-auto rounded-lg ring-1 ring-slate-200" role="radiogroup" aria-label="Completed requests">
            {!list.data ? <li className="px-3 py-2 text-sm text-slate-500">Loading…</li>
              : list.data.items.length === 0 ? <li className="px-3 py-2 text-sm text-slate-500">No unpaid completed requests match.</li>
              : list.data.items.map((r) => (
                <li key={r.id}>
                  <button type="button" role="radio" aria-checked={requestId === r.id} onClick={() => choose(r)}
                    className={cx('flex w-full items-center gap-3 px-3 py-2 text-left text-sm', requestId === r.id ? 'bg-accent-50' : 'hover:bg-slate-50')}>
                    <span className={cx('flex size-4 shrink-0 items-center justify-center rounded-full border', requestId === r.id ? 'border-accent-600 bg-accent-600 text-white' : 'border-slate-300')}>
                      {requestId === r.id && <Check className="size-3" />}
                    </span>
                    <span className="w-28 shrink-0 font-medium tabular text-slate-900">{r.id}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-600">{r.category} · {r.customer_name} → {r.mechanic_name}</span>
                    {r.overdue && <Badge tone="amber">{r.days_waiting} days unrecorded</Badge>}
                    {r.expected_paise != null && <span className="shrink-0 text-xs tabular text-slate-500">{fmtINR(r.expected_paise)}</span>}
                    <span className="shrink-0 text-xs text-slate-400">{fmtDate(r.completed_at)}</span>
                    {r.is_demo ? <Badge tone="amber">Demo</Badge> : null}
                  </button>
                </li>
              ))}
          </ul>
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)" htmlFor={ids.amount} error={errors.amount}
            hint={expected != null ? `${chosen?.entered_by_staff ? 'Entered by staff' : 'Mechanic report'}: ${fmtINR(expected)}${commission != null && status === 'success' ? ` · commission ${fmtINR(commission)}` : ''}` : commission != null && status === 'success' ? `Commission at ${commissionPercent}%: ${fmtINR(commission)} · mechanic share ${fmtINR(paise! - commission)}` : undefined}>
            <Input id={ids.amount} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="850.00" invalid={!!errors.amount} />
          </Field>
          <Field label="Outcome">
            <Select value={status} onChange={(e) => setStatus(e.target.value as 'success' | 'failed')}>
              <option value="success">Received</option>
              <option value="failed">Attempted but failed</option>
            </Select>
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => { setMethod(e.target.value); if (e.target.value !== 'cash') setCollectedBy('platform'); }}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Who received the money">
            <Select value={collectedBy} onChange={(e) => setCollectedBy(e.target.value as 'platform' | 'mechanic')}>
              <option value="mechanic">Mechanic, directly from customer</option>
              <option value="platform">SaarthiMitra account</option>
            </Select>
          </Field>
          <Field label={<>Reference {needsRef ? <span className="text-red-600">*</span> : <span className="text-slate-400">(optional)</span>}</>} htmlFor={ids.ref} error={errors.reference}>
            <Input id={ids.ref} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder="UTR / approval code" invalid={!!errors.reference} />
          </Field>
          <Field label="Paid at" htmlFor={ids.at} error={errors.at}>
            <Input id={ids.at} type="datetime-local" value={receivedAt} max={nowLocal()} onChange={(e) => setReceivedAt(e.target.value)} invalid={!!errors.at} />
          </Field>
        </div>
        {differs && (
          <Field label={<>Why is it different from the mechanic's report ({fmtINR(expected!)})? <span className="text-red-600">*</span></>} error={errors.mismatch}>
            <Input value={mismatchReason} onChange={(e) => setMismatchReason(e.target.value)} maxLength={300} placeholder="e.g. Customer paid less after a discount" invalid={!!errors.mismatch} />
          </Field>
        )}
        {status === 'failed' && (
          <Field label="Why it failed" error={errors.failure}>
            <Input value={failureReason} onChange={(e) => setFailureReason(e.target.value)} maxLength={300} placeholder="e.g. UPI request declined by bank" invalid={!!errors.failure} />
          </Field>
        )}
        <Field label={<>Note <span className="text-slate-400">(optional)</span></>}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-16" />
        </Field>
        {collectedBy === 'mechanic' && status === 'success' && <p className="text-xs text-slate-500">The mechanic already holds this money, so they will owe the commission to SaarthiMitra. It appears under Payouts.</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
