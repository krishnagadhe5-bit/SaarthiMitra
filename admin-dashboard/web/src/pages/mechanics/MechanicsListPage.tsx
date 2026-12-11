import { Wrench } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDate, fmtNumber } from '../../lib/format';
import type { MechanicRow, Paged } from '../../lib/types';
import { Avatar, Badge, Button, Card, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { AvailabilityDot, VerificationBadge } from '../../components/ui/StatusBadge';
import { RatingInline } from './Stars';

const KEYS = ['q', 'verification', 'profileChange', 'availability', 'category', 'city', 'sort'] as const;

export const mechanicColumns: Column<MechanicRow>[] = [
  {
    key: 'name', header: 'Mechanic', cell: (m) => (
      <div className="flex items-center gap-3">
        <Avatar name={m.name} />
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{m.name}</p>
          <p className="truncate text-xs text-slate-500">{m.business_name ?? 'Independent'} · ID {m.id}</p>
        </div>
      </div>
    ),
  },
  { key: 'loc', header: 'Location', hideBelow: 'md', cell: (m) => <div className="text-xs"><p className="text-slate-700">{m.city}</p><p className="text-slate-400">{m.area ?? '—'}</p></div> },
  {
    key: 'cats', header: 'Services', hideBelow: 'xl', cell: (m) => (
      <div className="flex max-w-64 flex-wrap gap-1">
        {m.categories.slice(0, 2).map((c) => <Badge key={c.id}>{c.name}</Badge>)}
        {m.categories.length > 2 && <Badge>+{m.categories.length - 2}</Badge>}
      </div>
    ),
  },
  { key: 'status', header: 'Verification', cell: (m) => <VerificationBadge status={m.verification_status} /> },
  { key: 'avail', header: 'Availability', hideBelow: 'sm', cell: (m) => <AvailabilityDot availability={m.availability} /> },
  { key: 'rating', header: 'Rating', hideBelow: 'lg', cell: (m) => <RatingInline avg={m.rating_avg} count={m.rating_count} /> },
  { key: 'jobs', header: 'Jobs done', hideBelow: 'lg', className: 'text-right', cell: (m) => <span className="tabular text-slate-700">{fmtNumber(m.completed_jobs)}</span> },
  { key: 'applied', header: 'Applied', hideBelow: 'xl', cell: (m) => <span className="text-xs text-slate-500">{fmtDate(m.applied_at)}</span> },
];

export default function MechanicsListPage() {
  const { meta } = useAuth();
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<Paged<MechanicRow>>(`/mechanics${qs({ ...values, page, pageSize: 20 })}`);

  return (
    <>
      <PageHeader title="Mechanics" description="Every mechanic and garage partner who has applied to SaarthiMitra." />
      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search name, business, phone, area or ID" className="sm:w-80" />
          <Select value={values.verification} onChange={(e) => set({ verification: e.target.value })} aria-label="Verification status" className="sm:w-44">
            <option value="">All verification</option>
            <option value="pending">Pending</option>
            <option value="under_review">Under review</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
          </Select>
          <Select value={values.availability} onChange={(e) => set({ availability: e.target.value })} aria-label="Availability" className="sm:w-36">
            <option value="">Any availability</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
          </Select>
          <Select value={values.category} onChange={(e) => set({ category: e.target.value })} aria-label="Service category" className="sm:w-52">
            <option value="">All services</option>
            {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={values.city} onChange={(e) => set({ city: e.target.value })} aria-label="City" className="sm:w-48">
            <option value="">All cities</option>
            {data?.filters?.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select value={values.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="sm:w-40">
            <option value="">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="rating">Highest rated</option>
            <option value="jobs">Most jobs</option>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton />
          : data.items.length === 0 ? (
            <EmptyState icon={<Wrench className="size-5" />} title={active ? 'No mechanics match these filters' : 'No mechanics yet'}
              description={active ? 'Try a different search or clear the filters.' : 'Mechanics appear here once they apply.'}
              action={active ? <Button size="sm" onClick={clear}>Clear filters</Button> : undefined} />
          ) : (
            <>
              <DataTable columns={mechanicColumns} rows={data.items} rowKey={(m) => m.id} rowHref={(m) => `/mechanics/${m.id}`} dim={loading} caption="Mechanics" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
    </>
  );
}
