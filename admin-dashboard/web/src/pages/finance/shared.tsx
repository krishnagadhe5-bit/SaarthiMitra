import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, XCircle } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Badge } from '../../components/ui/primitives';

export const METHOD_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', other: 'Other' };

export function TxStatusBadge({ status }: { status: 'success' | 'failed' | 'refunded' }) {
  if (status === 'success') return <Badge tone="green" icon={<CheckCircle2 className="size-3" />}>Received</Badge>;
  if (status === 'refunded') return <Badge tone="amber" icon={<RotateCcw className="size-3" />}>Refunded</Badge>;
  return <Badge tone="red" icon={<XCircle className="size-3" />}>Failed</Badge>;
}

/** Local datetime-local value for "now". */
export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** States plainly where finance data comes from, and flags a missing commission rate. */
export function FinanceNotice({ commissionPercent }: { commissionPercent: number | null | undefined }) {
  const { can } = useAuth();
  return (
    <div className="mb-6 space-y-3">
      <div className="flex gap-3 rounded-xl bg-sky-50 p-3.5 text-sm text-sky-900 ring-1 ring-sky-200" role="note">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p><span className="font-semibold">No payment gateway is connected.</span> Every figure here comes from payments and settlements recorded by finance staff.
          Nothing is estimated or generated.</p>
      </div>
      {commissionPercent === null && (
        <div className="flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="alert">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">Platform commission isn't set.</span> "Record payment" stays disabled until a Super Admin enters the rate (Settings, Finance, Platform commission). There is no default rate.{' '}
            {can('settings.manage') ? <Link to="/settings" className="font-medium underline">Set it in Settings</Link> : 'Ask a Super Admin to set it in Settings.'}</p>
        </div>
      )}
    </div>
  );
}
