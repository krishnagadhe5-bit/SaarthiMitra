import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, HandCoins } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useMutation } from '../../hooks/useApi';
import { fmtDateTime, fmtINR } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, Card, CardHeader, DescriptionList, Field, Input, Select, Textarea } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState, PageLoading } from '../../components/ui/States';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { METHOD_LABEL, TxStatusBadge, nowLocal } from './shared';
import { BalanceText, type Balance } from './PayoutsPage';

interface Payout {
  id: string; direction: 'to_mechanic' | 'from_mechanic'; amount_paise: number; method: string; reference: string | null; note: string | null;
  paid_at: string; status: 'completed' | 'void'; void_reason: string | null; recorded_by_name: string | null; recorded_at: string; is_demo: number;
}
interface Tx { id: string; request_id: string; amount_paise: number; commission_paise: number; method: string; collected_by: 'platform' | 'mechanic'; status: 'success' | 'failed' | 'refunded'; received_at: string }
interface Detail { balance: Balance; payouts: Payout[]; transactions: Tx[] }

function SettleDialog({ open, onClose, balance, onDone }: { open: boolean; onClose: () => void; balance: Balance; onDone: () => void }) {
  const toast = useToast();
  const direction = balance.balance > 0 ? 'to_mechanic' : 'from_mechanic';
  const max = Math.abs(balance.balance);
  const ids = { amount: useId(), ref: useId(), at: useId() };
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('upi');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(nowLocal());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, loading, error, setError } = useMutation((body: unknown) => api<{ id: string }>('/finance/payouts', { method: 'POST', body }));

  useEffect(() => {
    if (!open) return;
    setAmount((max / 100).toFixed(2)); setMethod('upi'); setReference(''); setPaidAt(nowLocal()); setNote(''); setErrors({}); setError(null);
  }, [open, max, setError]);

  const validate = () => {
    const e: Record<string, string> = {};
    const ok = /^\d+(\.\d{1,2})?$/.test(amount.trim());
    const paise = ok ? Math.round(Number(amount) * 100) : 0;
    if (!ok || paise <= 0) e.amount = 'Enter an amount in rupees.';
    else if (paise > max) e.amount = `Can't be more than the outstanding ${fmtINR(max)}.`;
    if (method !== 'cash' && !reference.trim()) e.reference = 'Enter the transfer reference.';
    if (!paidAt || new Date(paidAt).getTime() > Date.now() + 5 * 60000) e.at = 'Choose a time that is not in the future.';
    return e;
  };
  const shown = Object.keys(errors).length > 0;
  useEffect(() => { if (shown) setErrors(validate()); }, [amount, method, reference, paidAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await run({ mechanicId: balance.id, direction, amount: amount.trim(), method, reference: reference.trim() || undefined, note: note.trim() || undefined, paidAt: new Date(paidAt).toISOString() });
      toast.success('Settlement recorded', r.id);
      onClose(); onDone();
    } catch { /* inline */ }
  };

  return (
    <Modal open={open} onClose={onClose} locked={loading} title={direction === 'to_mechanic' ? `Record payout to ${balance.name}` : `Record commission received from ${balance.name}`}
      description="Record money that has already moved. This page does not send or request money."
      footer={<><Button onClick={onClose} disabled={loading}>Cancel</Button><Button type="submit" form="settle" variant="primary" loading={loading}>Record settlement</Button></>}>
      <form id="settle" onSubmit={submit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)" htmlFor={ids.amount} error={errors.amount} hint={`Outstanding: ${fmtINR(max)}`}>
            <Input id={ids.amount} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} invalid={!!errors.amount} />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {['upi', 'bank_transfer', 'cash', 'other'].map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
            </Select>
          </Field>
          <Field label={<>Reference {method !== 'cash' ? <span className="text-red-600">*</span> : <span className="text-slate-400">(optional)</span>}</>} htmlFor={ids.ref} error={errors.reference}>
            <Input id={ids.ref} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder="UTR / transfer ID" invalid={!!errors.reference} />
          </Field>
          <Field label="Paid at" htmlFor={ids.at} error={errors.at}>
            <Input id={ids.at} type="datetime-local" value={paidAt} max={nowLocal()} onChange={(e) => setPaidAt(e.target.value)} invalid={!!errors.at} />
          </Field>
        </div>
        <Field label={<>Note <span className="text-slate-400">(optional)</span></>}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-16" />
        </Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

export default function MechanicSettlementPage() {
  const { mechanicId } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, reload } = useApi<Detail>(`/finance/balances/${mechanicId}`);
  const [settling, setSettling] = useState(false);
  const [voiding, setVoiding] = useState<Payout | null>(null);

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const b = data.balance;
  const manage = can('finance.manage');

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Finance' }, { label: 'Payouts', to: '/finance/payouts' }, { label: b.name }]}
        title={<span className="flex items-center gap-2">{b.name}{b.is_demo ? <Badge tone="amber">Demo</Badge> : null}</span>}
        description={b.city ?? undefined}
        actions={<>
          {can('mechanics.view') && <Link to={`/mechanics/${b.id}`} className="text-sm font-medium text-accent-600 hover:underline">Mechanic profile</Link>}
          {manage && b.balance !== 0 && <Button variant="primary" icon={<HandCoins className="size-4" />} onClick={() => setSettling(true)}>{b.balance > 0 ? 'Record payout' : 'Record collection'}</Button>}
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Balance" description={<BalanceText balance={b.balance} />} />
          <DescriptionList className="px-5 pb-5" items={[
            { label: 'Mechanic share of payments SaarthiMitra received', value: fmtINR(b.owed_to_mechanic) },
            { label: 'Commission on payments the mechanic received', value: fmtINR(b.owed_by_mechanic) },
            { label: 'Paid out to mechanic', value: fmtINR(b.paid_to_mechanic) },
            { label: 'Collected from mechanic', value: fmtINR(b.received_from_mechanic) },
          ]} />
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Settlements" />
          {data.payouts.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No settlements recorded yet.</p> : (
            <ul className="divide-y divide-slate-100">
              {data.payouts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                  <span className="mt-0.5 rounded-lg bg-slate-100 p-1.5 text-slate-500" aria-hidden>
                    {p.direction === 'to_mechanic' ? <ArrowUpRight className="size-4" /> : <ArrowDownLeft className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900">
                      <span className={p.status === 'void' ? 'line-through' : 'font-medium'}>{fmtINR(p.amount_paise)}</span>{' '}
                      {p.direction === 'to_mechanic' ? 'paid to mechanic' : 'received from mechanic'} · {METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ''}
                      {p.status === 'void' && <Badge tone="red" className="ml-2">Void</Badge>}
                    </p>
                    <p className="text-xs text-slate-500">{p.id} · {fmtDateTime(p.paid_at)} · recorded by {p.recorded_by_name ?? '—'}</p>
                    {p.note && <p className="mt-1 text-xs text-slate-600">{p.note}</p>}
                    {p.void_reason && <p className="mt-1 text-xs text-red-700">Voided: {p.void_reason}</p>}
                  </div>
                  {manage && p.status === 'completed' && <Button size="sm" variant="ghost" onClick={() => setVoiding(p)}>Void</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Payments for this mechanic's jobs" description="Latest 100" />
        {data.transactions.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No payments recorded.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Payment</th><th className="px-3 py-2 font-medium">Paid at</th><th className="px-3 py-2 font-medium">Received by</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 text-right font-medium">Commission</th><th className="px-5 py-2 font-medium">Status</th>
              </tr></thead>
              <tbody>{data.transactions.map((t) => (
                <tr key={t.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-2"><p className="font-medium text-slate-900">{t.id}</p><p className="text-xs text-slate-500">{t.request_id}</p></td>
                  <td className="px-3 py-2 text-xs text-slate-600">{fmtDateTime(t.received_at)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{t.collected_by === 'mechanic' ? 'Mechanic' : 'SaarthiMitra'} · {METHOD_LABEL[t.method]}</td>
                  <td className="px-3 py-2 text-right">{fmtINR(t.amount_paise)}</td>
                  <td className="px-3 py-2 text-right text-slate-600">{t.status === 'success' ? fmtINR(t.commission_paise) : '—'}</td>
                  <td className="px-5 py-2"><TxStatusBadge status={t.status} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      {manage && b.balance !== 0 && <SettleDialog open={settling} onClose={() => setSettling(false)} balance={b} onDone={reload} />}
      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} tone="danger" confirmLabel="Void settlement"
        title={`Void ${voiding ? fmtINR(voiding.amount_paise) : ''} settlement?`}
        description="Use this when a settlement was recorded by mistake or the transfer bounced. The balance goes back up by this amount. The record is kept, marked void."
        reason={{ label: 'Reason', required: true, minLength: 5 }}
        onConfirm={async (reason) => {
          await api(`/finance/payouts/${voiding!.id}/void`, { method: 'POST', body: { reason } });
          toast.success('Settlement voided', voiding!.id);
          reload();
        }} />
    </>
  );
}
