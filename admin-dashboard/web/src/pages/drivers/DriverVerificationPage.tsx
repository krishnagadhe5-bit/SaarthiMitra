import { IdCard } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDate, fmtDuration } from '../../lib/format';
import type { Paged } from '../../lib/types';
import { Avatar, Card } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { DriverDocBadge } from './driverStatus';

type Tab = 'pending' | 'rejected' | 'verified';
const TABS: { value: Tab; label: string }[] = [
  { value: 'pending', label: 'Waiting for review' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'verified', label: 'Verified' },
];

export interface DriverQueueRow {
  id: number; name: string; phone: string; city: string | null; registered_at: string; licence_status: string; submitted_at: string;
  truck_count: number; trucks_pending: number; trucks_verified: number; trucks_rejected: number;
}

function TruckSummary({ r }: { r: DriverQueueRow }) {
  if (!r.truck_count) return <span className="text-slate-400">No truck added</span>;
  const parts = [
    r.trucks_pending && `${r.trucks_pending} waiting`, r.trucks_verified && `${r.trucks_verified} verified`, r.trucks_rejected && `${r.trucks_rejected} rejected`,
  ].filter(Boolean);
  return <span className="text-slate-600">{r.truck_count} truck{r.truck_count > 1 ? 's' : ''}{parts.length ? ` · ${parts.join(', ')}` : ' · no RC sent'}</span>;
}

const columns = (tab: Tab): Column<DriverQueueRow>[] => [
  {
    key: 'name', header: 'Truck driver', cell: (r) => (
      <div className="flex items-center gap-3">
        <Avatar name={r.name} />
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{r.name}</p>
          <p className="truncate text-xs text-slate-500">{r.phone}{r.city ? ` · ${r.city}` : ''}</p>
        </div>
      </div>
    ),
  },
  { key: 'licence', header: 'Driving licence', cell: (r) => <DriverDocBadge status={r.licence_status ?? 'NOT_SUBMITTED'} /> },
  { key: 'trucks', header: 'Truck documents', hideBelow: 'sm', cell: (r) => <TruckSummary r={r} /> },
  {
    key: 'sent', header: 'Sent', hideBelow: 'md', cell: (r) => (
      <div className="text-xs"><p className="text-slate-700">{fmtDate(r.submitted_at)}</p>
        {tab === 'pending' && <p className="text-slate-400">Waiting {fmtDuration(r.submitted_at)}</p>}</div>
    ),
  },
];

export default function DriverVerificationPage() {
  const { values, page, set } = useFilters(['tab', 'q'] as const);
  const tab = (TABS.some((t) => t.value === values.tab) ? values.tab : 'pending') as Tab;
  const [text, setText] = useSearchBox(values.q, (q) => set({ q, tab: values.tab }));
  const summary = useApi<{ counts: Record<Tab, number> }>('/driver-verification/summary');
  const { data, error, loading, reload } = useApi<Paged<DriverQueueRow>>(`/driver-verification${qs({ tab, q: values.q, page, pageSize: 20 })}`);

  return (
    <>
      <PageHeader title="Driver verification"
        description="Driving licences and truck documents (RC) sent from the truck driver app. Open a driver to view the documents and approve or reject them." />
      <Card>
        <Tabs label="Verification status" value={tab} onChange={(v) => set({ tab: v === 'pending' ? '' : v, q: values.q })}
          tabs={TABS.map((t) => ({ ...t, count: summary.data?.counts[t.value] }))} />
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search name, phone or truck number" className="sm:w-80" />
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={4} />
          : data.items.length === 0 ? (
            <EmptyState icon={<IdCard className="size-5" />}
              title={tab === 'pending' ? 'Nothing waiting for review' : tab === 'rejected' ? 'No rejected drivers' : 'No verified drivers yet'}
              description={values.q ? 'No drivers match your search.' : tab === 'pending' ? 'New licence and truck documents from the driver app appear here.' : undefined} />
          ) : (
            <>
              <DataTable columns={columns(tab)} rows={data.items} rowKey={(r) => r.id} rowHref={(r) => `/drivers/verification/${r.id}`} dim={loading} caption="Truck drivers" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p), tab: values.tab, q: values.q })} />
            </>
          )}
      </Card>
    </>
  );
}
