import { Flag, Star, ThumbsDown, TrendingDown, TrendingUp } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtMonth, fmtMonthYear, fmtNumber, fmtRelative } from '../../lib/format';
import type { MechanicRating, Paged, ReviewSummary } from '../../lib/types';
import { Button, Card, CardHeader, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { VerificationBadge } from '../../components/ui/StatusBadge';
import { StatTile } from '../../components/ui/StatTile';
import { ChartCard, HBars, ScaleLine } from '../../components/charts/Charts';
import { Stars } from '../mechanics/Stars';

const KEYS = ['sort', 'minReviews'] as const;

const columns: Column<MechanicRating>[] = [
  { key: 'name', header: 'Mechanic', cell: (m) => <div><p className="font-medium text-slate-900">{m.name}</p><p className="text-xs text-slate-500">{m.city}</p></div> },
  { key: 'avg', header: 'Average', cell: (m) => <span className="flex items-center gap-2"><Stars value={m.avg} /><span className="tabular text-sm text-slate-800">{m.avg.toFixed(2)}</span></span> },
  { key: 'count', header: 'Reviews', className: 'text-right', cell: (m) => <span className="tabular text-slate-700">{fmtNumber(m.count)}</span> },
  {
    key: 'low', header: '1–2 stars', className: 'text-right', hideBelow: 'sm',
    cell: (m) => <span className={`tabular ${m.low ? 'font-medium text-red-700' : 'text-slate-400'}`}>{fmtNumber(m.low)}</span>,
  },
  { key: 'last', header: 'Last review', hideBelow: 'lg', cell: (m) => <span className="text-xs text-slate-500">{fmtRelative(m.last_review_at)}</span> },
  { key: 'status', header: 'Status', hideBelow: 'md', cell: (m) => <VerificationBadge status={m.verification_status} /> },
];

function Delta({ now, prev }: { now: number | null; prev: number | null }) {
  if (now == null || prev == null) return <span>No earlier period to compare</span>;
  const d = Math.round((now - prev) * 100) / 100;
  if (d === 0) return <span>Same as the previous 30 days</span>;
  const Icon = d > 0 ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className={`size-3.5 ${d > 0 ? 'text-emerald-600' : 'text-red-600'}`} aria-hidden />
      {d > 0 ? '+' : '−'}{Math.abs(d).toFixed(2)} vs previous 30 days ({prev.toFixed(2)})
    </span>
  );
}

export default function RatingsPage() {
  const summary = useApi<ReviewSummary>('/reviews/summary');
  const { values, page, set, clear, active } = useFilters(KEYS);
  const list = useApi<Paged<MechanicRating> & { minReviews: number }>(`/reviews/mechanics${qs({ ...values, page, pageSize: 15 })}`);
  const s = summary.data;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Reviews' }, { label: 'Ratings' }]} title="Ratings"
        description="Service quality from customer ratings. Flagged reviews are excluded from every figure on this page." />

      {summary.error ? <Card><ErrorState error={summary.error} onRetry={summary.reload} /></Card> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Average rating" icon={<Star className="size-4" />}
              value={s ? (s.overall.avg != null ? s.overall.avg.toFixed(2) : '—') : undefined}
              hint={s && `${fmtNumber(s.overall.count)} reviews, all time`} />
            <StatTile label="Last 30 days" icon={<Star className="size-4" />}
              value={s ? (s.last30.avg != null ? s.last30.avg.toFixed(2) : '—') : undefined}
              hint={s && <Delta now={s.last30.avg} prev={s.last30.prevAvg} />} />
            <StatTile label="Low ratings, last 30 days" icon={<ThumbsDown className="size-4" />} tone={s && s.last30.low ? 'warn' : undefined}
              value={s ? fmtNumber(s.last30.low) : undefined}
              hint={s && `1–2 stars, of ${fmtNumber(s.last30.count)} reviews`} to="/reviews/feedback?rating=low" />
            <StatTile label="Flagged reviews" icon={<Flag className="size-4" />}
              value={s ? fmtNumber(s.flagged) : undefined} hint="Excluded from averages" to="/reviews/feedback?flagged=1" />
          </div>

          {s && (
            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              <ChartCard className="lg:col-span-2" title="Average rating by month" description="Last 12 months. Months with no reviews are left blank."
                table={{ columns: ['Month', 'Average', 'Reviews'], rows: s.trend.map((t) => [fmtMonthYear(t.month), t.avg ?? '—', t.reviews]) }}
                empty={s.trend.every((t) => t.avg == null)}>
                <ScaleLine data={s.trend} x="month" y="avg" name="Average rating" xFormat={fmtMonth} domain={[1, 5]}
                  extra={(r) => <p className="mt-0.5 text-slate-500">{fmtNumber(Number(r.reviews))} reviews</p>} />
              </ChartCard>
              <ChartCard title="Rating distribution" description="All non-flagged reviews"
                table={{ columns: ['Stars', 'Reviews'], rows: s.overall.distribution.map((d) => [`${d.stars} stars`, d.count]) }}
                empty={!s.overall.count}>
                <HBars data={s.overall.distribution.map((d) => ({ label: `${d.stars} star${d.stars > 1 ? 's' : ''}`, count: d.count }))} label="label" value="count" name="Reviews" height={220} />
              </ChartCard>
            </div>
          )}
        </>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Mechanic ratings" description={`Mechanics with at least ${list.data?.minReviews ?? 3} reviews`} />
          <FilterBar>
            <Select value={values.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="sm:w-56">
              <option value="">Lowest rated first</option>
              <option value="highest">Highest rated first</option>
              <option value="most_low">Most low ratings</option>
            </Select>
            <Select value={values.minReviews} onChange={(e) => set({ minReviews: e.target.value })} aria-label="Minimum reviews" className="sm:w-44">
              <option value="">At least 3 reviews</option>
              <option value="5">At least 5 reviews</option>
              <option value="10">At least 10 reviews</option>
              <option value="1">Any number</option>
            </Select>
            {active && <Button variant="ghost" size="sm" onClick={clear}>Reset</Button>}
          </FilterBar>
          {list.error ? <ErrorState error={list.error} onRetry={list.reload} />
            : !list.data ? <TableSkeleton rows={6} cols={5} />
            : list.data.items.length === 0 ? <EmptyState icon={<Star className="size-5" />} title="No mechanics have enough reviews yet" />
            : (
              <>
                <DataTable columns={columns} rows={list.data.items} rowKey={(m) => m.id} rowHref={(m) => `/mechanics/${m.id}`} dim={list.loading} caption="Mechanic ratings" />
                <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => set({ page: String(p) })} />
              </>
            )}
        </Card>

        <Card>
          <CardHeader title="By service" description="Average rating per assistance category" />
          {!s ? <TableSkeleton rows={5} cols={2} /> : s.byCategory.length === 0 ? <EmptyState title="No ratings yet" /> : (
            <ul className="divide-y divide-slate-100 px-5 pb-3">
              {s.byCategory.map((c) => (
                <li key={c.name} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0 truncate text-sm text-slate-800">{c.name}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Stars value={c.avg} size="size-3" />
                    <span className="w-9 text-right text-sm font-medium text-slate-900 tabular">{c.avg.toFixed(2)}</span>
                    <span className="w-12 text-right text-xs text-slate-400 tabular">{fmtNumber(c.count)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
