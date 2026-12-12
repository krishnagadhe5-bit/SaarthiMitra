import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../../lib/api';
import type { RequestStatus } from '../../lib/types';
import { Button, Field, Input, Textarea } from '../../components/ui/primitives';
import { Modal } from '../../components/ui/Modal';
import { RequestStatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { REQUEST_STATUS_LABEL } from '../../lib/format';

/** Manual progress update, e.g. when staff confirm progress by phone. */
export function StatusDialog({ open, onClose, onDone, requestId, current, options, needsFinalAmount = false }: {
  open: boolean; onClose: () => void; onDone: () => void; requestId: string; current: RequestStatus; options: RequestStatus[];
  /** No completion report from the mechanic: completing from the console needs the final amount. */
  needsFinalAmount?: boolean;
}) {
  const toast = useToast();
  const [next, setNext] = useState<RequestStatus | null>(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (open) { setNext(options[0] ?? null); setNote(''); setAmount(''); setAmountError(null); setError(null); } }, [open, options]);

  const submit = async () => {
    if (!next) return;
    if (note.trim().length < 5) { setError('Explain how this was confirmed (at least 5 characters).'); return; }
    const askAmount = next === 'completed' && needsFinalAmount;
    if (askAmount && !/^d+(.d{1,2})?$/.test(amount.trim())) { setAmountError('Enter the final amount charged, in rupees (e.g. 850 or 850.50).'); return; }
    setAmountError(null);
    setBusy(true);
    setError(null);
    try {
      await api(`/requests/${requestId}/status`, { method: 'POST', body: { status: next, note: note.trim(), ...(askAmount ? { finalAmount: amount.trim() } : {}) } });
      toast.success('Progress updated', `${requestId}: ${REQUEST_STATUS_LABEL[next]}`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} locked={busy} size="sm" title="Update progress"
      description="Status normally updates from the mechanic app. Use this when you've confirmed progress another way, such as a phone call."
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" loading={busy} onClick={submit} disabled={!next}>Update status</Button>
      </>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <RequestStatusBadge status={current} />
          <ArrowRight className="size-4 text-slate-400" />
          {options.length === 1 ? <RequestStatusBadge status={options[0]!} /> : (
            <select value={next ?? ''} onChange={(e) => setNext(e.target.value as RequestStatus)} className="h-8 rounded-md text-sm ring-1 ring-slate-300">
              {options.map((o) => <option key={o} value={o}>{REQUEST_STATUS_LABEL[o]}</option>)}
            </select>
          )}
        </div>
        <Field label={<>How was this confirmed? <span className="text-red-600">*</span></>} htmlFor="status-note" error={error}>
          <Textarea id="status-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} invalid={!!error}
            placeholder="e.g. Called mechanic. Reached the customer at 14:20." />
        </Field>
        {next === 'completed' && needsFinalAmount && (
          <Field label={<>Final amount charged (₹) <span className="text-red-600">*</span></>} htmlFor="status-amount" error={amountError}
            hint="The mechanic sent no completion report, so the amount is needed. The driver sees it and finance records the payment against it.">
            <Input id="status-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="850.00" invalid={!!amountError} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
