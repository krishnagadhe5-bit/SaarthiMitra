import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { fmtMinutes, fmtNumber, fmtPct } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Card, CardHeader } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState } from '../../components/ui/States';
import { StatTile } from '../../components/ui/StatTile';
import { DemoNote, ReportFilters, useReportFilters } from './shared';

interface Stat { count: number; median: number | null; p90: number | null; within_target: number | null }
interface Breakdown { label: string; requests: number; completion_rate: number | null; cancellation_rate: number | null; median_assign: number | null; median_arrival: number | null }
interface Perf {
  range: { from: string; to: string };
  targets: { assign: number | null; arrival: number | null };
  times: { assign: Stat; arrival: Stat; service: Stat; total: Stat };
  rates: { requests: number; completion_rate: number | null; cancellation_rate: number | null; cancelled_before_assign: number };
  byCity: Breakdown[]; byCategory: Breakdown[];
  mechanics: { id: number; name: string; city: string | null; jobs: number; completed: number; completion_rate: number | null; median_arrival: number | null; avg_rating: number | null; ratings: number }[];
  namesHidden: boolean;
}

function TimeTile({ label, s, target }: { label: string; s: Stat | undefined; target?: number | null }) {
  return (
    <StatTile label={label} value={s && fmtMinutes(s.median)}
      tone={s && target != null && s.median != null && s.median > target ? 'warn' : undefined}
      hint={s && (s.count === 0 ? 'No timed requests' : <>
        Median of {fmtNumber(s.count)} · 90% within {fmtMinutes(s.p90)}
        {target != null && <><br />Target {target} min · {fmtPct(s.within_target)} on time</>}
      </>)} />
  );
}

function BreakdownTable({ title, rows, first }: { title: string; rows: Breakdown[]; first: string }) {
  return (
    <Card>
      <CardHeader title={title} />
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No requests in this period.</p> : (
        <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full text-sm tabular">
            <caption className="sr-only">{title}</caption>
            <thead><tr className="text-left text-xs text-slate-500">
              <th className="py-2 font-medium">{first}</th><th className="py-2 text-right font-medium">Requests</th>
              <th className="py-2 text-right font-medium">To assign</th><th className="py-2 text-right font-medium">To arrive</th>
              <th className="hidden py-2 text-right font-medium sm:table-cell">Cancelled</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100">
                <td className="py-2 text-slate-800">{r.label}</td>
                <td className="py-2 text-right">{fmtNumber(r.requests)}</td>
                <td className="py-2 text-right text-slate-600">{fmtMinutes(r.median_assign)}</td>
                <td className="py-2 text-right text-slate-600">{fmtMinutes(r.median_arrival)}</td>
                <td className="hidden py-2 text-right text-slate-600 sm:table-cell">{fmtPct(r.cancellation_rate)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function PerformancePage() {
  const { can } = useAuth();
  const { values } = useReportFilters();
  const { data, error, reload } = useApi<Perf>(`/reports/performance${qs(values)}`);
  const overview = useApi<{ filters: { cities: string[] }; demoRows: number; totals: { requests: number } }>(`/reports/overview${qs(values)}`);
  const noTargets = data && data.targets.assign == null && data.targets.arrival == null;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Analytics' }, { label: 'Performance' }]} title="Performance"
        description="How quickly requests are assigned and reached, measured from request status history. Medians are used so a few outliers don't distort the picture." />
      <ReportFilters cities={overview.data?.filters.cities} />
      {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : (
        <>
          {overview.data && <DemoNote count={overview.data.demoRows} total={overview.data.totals.requests} />}
          {noTargets && (
            <div className="mb-6 flex gap-3 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700 ring-1 ring-slate-200" role="note">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>No response-time targets are set, so on-time percentages aren't shown. {can('settings.manage') ? <Link to="/settings" className="font-medium underline">Set targets in Settings</Link> : 'A Super Admin can set them in Settings.'}</p>
            </div>
          )}
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <TimeTile label="Request → mechanic assigned" s={data?.times.assign} target={data?.targets.assign} />
            <TimeTile label="Assigned → mechanic arrived" s={data?.times.arrival} target={data?.targets.arrival} />
            <TimeTile label="Arrived → job completed" s={data?.times.service} />
            <TimeTile label="Request → completed" s={data?.times.total} />
          </div>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile label="Completion rate" value={data && fmtPct(data.rates.completion_rate)} hint="Of requests that finished (completed or cancelled)" />
            <StatTile label="Cancellation rate" value={data && fmtPct(data.rates.cancellation_rate)} hint={data && `Of all ${fmtNumber(data.rates.requests)} requests`} />
            <StatTile label="Cancelled before a mechanic was assigned" value={data && fmtNumber(data.rates.cancelled_before_assign)}
              tone={data && data.rates.cancelled_before_assign > 0 ? 'warn' : undefined} hint="Customers who gave up waiting" />
          </div>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <BreakdownTable title="By city" rows={data?.byCity ?? []} first="City" />
            <BreakdownTable title="By service" rows={data?.byCategory ?? []} first="Service" />
          </div>
          <Card>
            <CardHeader title="Mechanics" description={data?.namesHidden ? 'Names are hidden for your role.' : 'Sorted by jobs in this period'} />
            {!data ? null : data.mechanics.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No assigned jobs in this period.</p> : (
              <div className="max-h-[480px] overflow-auto">
                <table className="w-full text-sm tabular">
                  <thead className="sticky top-0 bg-white"><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="px-5 py-2 font-medium">Mechanic</th><th className="px-3 py-2 text-right font-medium">Jobs</th>
                    <th className="px-3 py-2 text-right font-medium">Completion</th><th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Median arrival</th>
                    <th className="px-5 py-2 text-right font-medium">Rating</th>
                  </tr></thead>
                  <tbody>{data.mechanics.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-2">
                        {data.namesHidden ? <span className="text-slate-700">{m.name}</span> : <Link to={`/mechanics/${m.id}`} className="text-slate-900 hover:text-accent-600">{m.name}</Link>}
                        {m.city && <span className="ml-2 text-xs text-slate-400">{m.city}</span>}
                      </td>
                      <td className="px-3 py-2 text-right">{fmtNumber(m.jobs)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{fmtPct(m.completion_rate)}</td>
                      <td className="hidden px-3 py-2 text-right text-slate-600 sm:table-cell">{fmtMinutes(m.median_arrival)}</td>
                      <td className="px-5 py-2 text-right text-slate-600">{m.avg_rating ?? '—'}{m.ratings ? <span className="text-xs text-slate-400"> ({m.ratings})</span> : null}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
