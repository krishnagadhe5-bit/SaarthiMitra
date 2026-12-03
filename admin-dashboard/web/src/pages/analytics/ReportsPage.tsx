import { qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { fmtDay, fmtNumber, fmtPct } from '../../lib/format';
import { Card, CardHeader } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState } from '../../components/ui/States';
import { StatTile } from '../../components/ui/StatTile';
import { DownloadLink } from '../../components/ui/DateRange';
import { C, ChartCard, Columns, HBars, Legend } from '../../components/charts/Charts';
import { DemoNote, ReportFilters, useReportFilters } from './shared';

interface Group { label: string; requests: number; completed: number; cancelled: number; emergency: number; completion_rate: number | null; avg_rating: number | null }
interface Overview {
  range: { from: string; to: string }; filters: { cities: string[] }; demoRows: number;
  totals: { requests: number; completed: number; cancelled: number; open: number; emergency: number; completion_rate: number | null; avg_rating: number | null; reviews: number; satisfied: number | null; new_users: number; new_mechanics: number };
  daily: { day: string; requests: number; completed: number; cancelled: number }[];
  hours: { hour: number; requests: number }[];
  byCity: Group[]; byCategory: Group[];
  ratingDistribution: { stars: number; count: number }[];
}

const hourLabel = (h: string) => { const n = Number(h); return n === 0 ? '12a' : n < 12 ? `${n}a` : n === 12 ? '12p' : `${n - 12}p`; };

function GroupTable({ title, rows, first }: { title: string; rows: Group[]; first: string }) {
  return (
    <Card>
      <CardHeader title={title} />
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No requests in this period.</p> : (
        <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full text-sm tabular">
            <caption className="sr-only">{title}</caption>
            <thead><tr className="text-left text-xs text-slate-500">
              <th className="py-2 font-medium">{first}</th><th className="py-2 text-right font-medium">Requests</th>
              <th className="py-2 text-right font-medium">Completion</th><th className="hidden py-2 text-right font-medium sm:table-cell">Emergency</th>
              <th className="py-2 text-right font-medium">Rating</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100">
                <td className="py-2 text-slate-800">{r.label}</td>
                <td className="py-2 text-right text-slate-900">{fmtNumber(r.requests)}</td>
                <td className="py-2 text-right text-slate-600">{fmtPct(r.completion_rate)}</td>
                <td className="hidden py-2 text-right text-slate-600 sm:table-cell">{fmtNumber(r.emergency)}</td>
                <td className="py-2 text-right text-slate-600">{r.avg_rating ?? '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function ReportsPage() {
  const { values } = useReportFilters();
  const query = qs(values);
  const { data, error, reload } = useApi<Overview>(`/reports/overview${query}`);
  const exports = useApi<{ items: { id: string; label: string; allowed: boolean }[] }>('/reports/exports');
  const t = data?.totals;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Analytics' }, { label: 'Reports' }]} title="Reports" description="Request volume, outcomes and satisfaction. Times are shown in IST." />
      <ReportFilters cities={data?.filters.cities} />
      {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : (
        <>
          {data && <DemoNote count={data.demoRows} total={data.totals.requests} />}
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Requests" value={t && fmtNumber(t.requests)} hint={t && `${fmtNumber(t.emergency)} emergency · ${fmtNumber(t.open)} still open`} />
            <StatTile label="Completion rate" value={t && fmtPct(t.completion_rate)} hint={t && `${fmtNumber(t.completed)} completed · ${fmtNumber(t.cancelled)} cancelled`} />
            <StatTile label="Average rating" value={t && (t.avg_rating ?? '—')} hint={t && `${fmtNumber(t.reviews)} reviews · ${fmtPct(t.satisfied)} rated 4★+`} />
            <StatTile label="New sign-ups" value={t && fmtNumber(t.new_users)} hint={t && `${fmtNumber(t.new_mechanics)} mechanics verified`} />
          </div>
          <ChartCard className="mb-6" title="Requests per day" empty={!!data && t!.requests === 0}
            legend={<Legend items={[{ label: 'Completed', color: C.s1 }, { label: 'Cancelled', color: C.s2 }]} />}
            table={{ columns: ['Day', 'Requests', 'Completed', 'Cancelled'], rows: (data?.daily ?? []).map((d) => [fmtDay(d.day), d.requests, d.completed, d.cancelled]) }}>
            <Columns data={data?.daily ?? []} x="day" xFormat={fmtDay}
              series={[{ key: 'completed', name: 'Completed', color: C.s1 }, { key: 'cancelled', name: 'Cancelled', color: C.s2 }]} />
          </ChartCard>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <ChartCard title="When requests come in" description="Hour of day, IST" empty={!!data && t!.requests === 0}
              table={{ columns: ['Hour', 'Requests'], rows: (data?.hours ?? []).map((h) => [hourLabel(String(h.hour)), h.requests]) }}>
              <Columns data={data?.hours ?? []} x="hour" xFormat={hourLabel} series={[{ key: 'requests', name: 'Requests', color: C.s1 }]} maxBarSize={16} />
            </ChartCard>
            <ChartCard title="Rating distribution" description="Flagged reviews excluded" empty={!!data && t!.reviews === 0}
              table={{ columns: ['Stars', 'Reviews'], rows: (data?.ratingDistribution ?? []).map((r) => [`${r.stars}★`, r.count]) }}>
              <HBars data={(data?.ratingDistribution ?? []).map((r) => ({ label: `${r.stars} star${r.stars > 1 ? 's' : ''}`, count: r.count }))} label="label" value="count" name="Reviews" />
            </ChartCard>
          </div>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <GroupTable title="By city" rows={data?.byCity ?? []} first="City" />
            <GroupTable title="By service" rows={data?.byCategory ?? []} first="Service" />
          </div>
          <Card>
            <CardHeader title="Export" description="CSV files for the date range and filters above. Every export is recorded in the audit log. Contact details are never included." />
            <div className="flex flex-wrap gap-2 px-5 pb-5">
              {(exports.data?.items ?? []).map((e) => e.allowed
                ? <DownloadLink key={e.id} href={`/reports/export${qs({ ...values, type: e.id })}`}>{e.label}</DownloadLink>
                : <span key={e.id} title="Your role can't export this report"><DownloadLink href="" disabled>{e.label}</DownloadLink></span>)}
            </div>
          </Card>
        </>
      )}
    </>
  );
}
