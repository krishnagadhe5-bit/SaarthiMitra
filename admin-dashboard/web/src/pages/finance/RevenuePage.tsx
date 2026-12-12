import { useApi } from '../../hooks/useApi';
import { useFilters } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtINR, fmtINRShort, fmtMonthYear, fmtNumber } from '../../lib/format';
import { Card, CardHeader } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState } from '../../components/ui/States';
import { StatTile } from '../../components/ui/StatTile';
import { DateRange } from '../../components/ui/DateRange';
import { C, ChartCard, Columns, Legend } from '../../components/charts/Charts';
import { FinanceNotice, METHOD_LABEL } from './shared';

interface Group { label: string; gross: number; commission: number; payments: number }
interface Revenue {
  range: { from: string; to: string };
  totals: { payments: number; gross: number; commission: number; commission_collected: number; commission_receivable: number; commission_received_from_mechanics: number; refunds: number; refunded: number; failed: number; net_to_mechanics: number; completed_requests: number; unpaid_completed: number; unrecorded_overdue: number; unrecorded_alert_days: number };
  monthly: { month: string; gross: number; commission: number; payments: number; refunded: number }[];
  byCategory: Group[]; byCity: Group[]; byMethod: Group[];
  commissionPercent: number | null;
}

const rupees = (p: number) => Math.round(p / 100);

function Breakdown({ title, rows, labelFor }: { title: string; rows: Group[]; labelFor?: (l: string) => string }) {
  const total = rows.reduce((s, r) => s + r.gross, 0) || 1;
  return (
    <Card>
      <CardHeader title={title} />
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No payments in this period.</p> : (
        <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full text-sm tabular">
            <caption className="sr-only">{title}</caption>
            <thead><tr className="text-left text-xs text-slate-500">
              <th className="py-2 font-medium">Group</th><th className="py-2 text-right font-medium">Payments</th>
              <th className="py-2 text-right font-medium">Gross</th><th className="py-2 text-right font-medium">Commission</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100">
                <td className="py-2">
                  <p className="text-slate-800">{labelFor ? labelFor(r.label) : r.label}</p>
                  <div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-1 rounded-full" style={{ width: `${(r.gross / total) * 100}%`, background: C.s1 }} /></div>
                </td>
                <td className="py-2 text-right text-slate-600">{fmtNumber(r.payments)}</td>
                <td className="py-2 text-right text-slate-900">{fmtINRShort(r.gross)}</td>
                <td className="py-2 text-right text-slate-600">{fmtINRShort(r.commission)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function RevenuePage() {
  const { values, set } = useFilters(['from', 'to'] as const);
  const { data, error, reload } = useApi<Revenue>(`/finance/revenue${qs(values)}`);
  const t = data?.totals;
  const months = (data?.monthly ?? []).map((m) => ({ month: m.month, gross: rupees(m.gross), commission: rupees(m.commission) }));

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Finance' }, { label: 'Revenue' }]} title="Revenue"
        description="Totals from recorded payments, by the date each payment was received."
        actions={<DateRange from={values.from} to={values.to} defaultDays={90} onChange={(v) => set(v)} />} />
      <FinanceNotice commissionPercent={data?.commissionPercent} />
      {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Gross received" value={t && fmtINR(t.gross)} hint={t && `${fmtNumber(t.payments)} payments`} />
            <StatTile label="Commission earned" value={t && fmtINR(t.commission)} hint={data?.commissionPercent != null ? `Current rate ${data.commissionPercent}%` : 'Rate not set'} />
            <StatTile label="Mechanic share" value={t && fmtINR(t.net_to_mechanics)} hint="Gross minus commission earned" />
            <StatTile label="Refunded" value={t && fmtINR(t.refunded)} hint={t && `${fmtNumber(t.refunds)} refunds · ${fmtNumber(t.failed)} failed attempts`} />
          </div>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Commission collected" value={t && fmtINR(t.commission_collected)} hint="Held by SaarthiMitra: kept from payments it received, plus paid back by mechanics in this period" />
            <StatTile label="Commission receivable" value={t && fmtINR(t.commission_receivable)} hint="Still owed by mechanics who took cash, as of now (not limited to the dates)" />
            <StatTile label="Unrecorded for too long" value={t && fmtNumber(t.unrecorded_overdue)} tone={t && t.unrecorded_overdue > 0 ? 'warn' : undefined}
              hint={t && `Completed ${t.unrecorded_alert_days}+ days ago with no payment recorded (all time)`} />
          </div>
          {t && t.unpaid_completed > 0 && (
            <p className="mb-6 rounded-xl bg-white p-3.5 text-sm text-slate-600 ring-1 ring-slate-200/80">
              <span className="font-semibold text-slate-900">{fmtNumber(t.unpaid_completed)}</span> of {fmtNumber(t.completed_requests)} requests completed in this period have no payment recorded,
              so these totals understate what customers actually paid.
            </p>
          )}
          <ChartCard className="mb-6" title="Monthly gross and commission" description="Rupees, successful payments only" empty={!!data && months.length === 0}
            legend={<Legend items={[{ label: 'Gross', color: C.s1 }, { label: 'Commission', color: C.s2 }]} />}
            table={{ columns: ['Month', 'Gross (₹)', 'Commission (₹)'], rows: months.map((m) => [fmtMonthYear(m.month), m.gross, m.commission]) }}>
            <Columns data={months} x="month" xFormat={fmtMonthYear} maxBarSize={36}
              series={[{ key: 'gross', name: 'Gross (₹)', color: C.s1 }, { key: 'commission', name: 'Commission (₹)', color: C.s2 }]} />
          </ChartCard>
          <div className="grid gap-6 lg:grid-cols-3">
            <Breakdown title="By service category" rows={data?.byCategory ?? []} />
            <Breakdown title="By city" rows={data?.byCity ?? []} />
            <Breakdown title="By payment method" rows={data?.byMethod ?? []} labelFor={(l) => METHOD_LABEL[l] ?? l} />
          </div>
        </>
      )}
    </>
  );
}
