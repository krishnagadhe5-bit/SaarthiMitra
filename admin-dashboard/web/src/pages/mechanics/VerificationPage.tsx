import { ShieldCheck } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDate, fmtDuration } from '../../lib/format';
import type { MechanicRow, Paged, VerificationStatus } from '../../lib/types';
import { Avatar, Card } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { VerificationBadge } from '../../components/ui/StatusBadge';

const TABS: { value: VerificationStatus; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'under_review', label: 'Under review' },
  { value: 'verified', label: 'Verified' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
];

const columns: Column<MechanicRow>[] = [
  {
    key: 'name', header: 'Applicant', cell: (m) => (
      <div className="flex items-center gap-3">
        <Avatar name={m.name} />
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{m.name}</p>
          <p className="truncate text-xs text-slate-500">{m.business_name ?? 'Independent'}</p>
        </div>
      </div>
    ),
  },
  { key: 'city', header: 'Location', hideBelow: 'md', cell: (m) => <span className="text-slate-600">{[m.area, m.city].filter(Boolean).join(', ')}</span> },
  { key: 'docs', header: 'Documents', hideBelow: 'sm', cell: (m) => <span className="text-slate-600 tabular">{m.document_count}</span> },
  { key: 'exp', header: 'Experience', hideBelow: 'lg', cell: (m) => <span className="text-slate-600">{m.experience_years != null ? `${m.experience_years} yrs` : '—'}</span> },
  { key: 'applied', header: 'Applied', cell: (m) => <div className="text-xs"><p className="text-slate-700">{fmtDate(m.applied_at)}</p>
    {['pending', 'under_review'].includes(m.verification_status) && <p className="text-slate-400">Waiting {fmtDuration(m.applied_at)}</p>}</div> },
  { key: 'status', header: 'Status', cell: (m) => <VerificationBadge status={m.verification_status} /> },
];

export default function VerificationPage() {
  const { values, page, set } = useFilters(['tab', 'q'] as const);
  const tab = (TABS.some((t) => t.value === values.tab) ? values.tab : 'pending') as VerificationStatus;
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const summary = useApi<{ counts: Record<VerificationStatus, number> }>('/mechanics/verification-summary');
  // Queue tabs show the longest-waiting applications first.
  const sort = tab === 'pending' || tab === 'under_review' ? 'oldest' : 'newest';
  const { data, error, loading, reload } = useApi<Paged<MechanicRow>>(`/mechanics${qs({ verification: tab, q: values.q, sort, page, pageSize: 20 })}`);

  return (
    <>
      <PageHeader title="Mechanic verification" description="Review applications, check documents, and approve or reject mechanics. Open an application to take action." />
      <Card>
        <Tabs label="Verification status" value={tab} onChange={(v) => set({ tab: v === 'pending' ? '' : v, q: values.q })}
          tabs={TABS.map((t) => ({ ...t, count: summary.data?.counts[t.value] }))} />
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search applicants" className="sm:w-80" />
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton />
          : data.items.length === 0 ? (
            <EmptyState icon={<ShieldCheck className="size-5" />}
              title={tab === 'pending' || tab === 'under_review' ? 'Nothing waiting here' : 'No mechanics in this status'}
              description={values.q ? 'No applicants match your search.' : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(m) => m.id} rowHref={(m) => `/mechanics/${m.id}`} dim={loading} caption="Applications" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p), tab: values.tab, q: values.q })} />
            </>
          )}
      </Card>
    </>
  );
}
