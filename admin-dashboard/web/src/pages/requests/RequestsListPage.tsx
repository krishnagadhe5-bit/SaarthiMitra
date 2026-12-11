import { useNavigate } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDateTime, fmtRelative, REQUEST_STATUS_LABEL } from '../../lib/format';
import type { Paged, RequestRow } from '../../lib/types';
import { Button, Card, Input, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { PriorityBadge, RequestStatusBadge } from '../../components/ui/StatusBadge';

export type Group = 'all' | 'active' | 'completed' | 'cancelled';
const KEYS = ['q', 'status', 'category', 'city', 'priority', 'from', 'to', 'unassigned', 'waiting', 'sort'] as const;
const GROUP_STATUSES: Record<Group, string[]> = {
  all: Object.keys(REQUEST_STATUS_LABEL),
  active: ['pending', 'accepted', 'mechanic_assigned', 'on_the_way', 'arrived', 'in_progress'],
  completed: [], cancelled: [],
};
const TITLES: Record<Group, [string, string]> = {
  all: ['Assistance requests', 'Every roadside assistance request raised by customers.'],
  active: ['Active requests', 'Requests that still need attention, from pending through service in progress.'],
  completed: ['Completed requests', 'Requests where service was delivered.'],
  cancelled: ['Cancelled requests', 'Requests cancelled by customers, mechanics, the system or staff.'],
};

const columns: Column<RequestRow>[] = [
  {
    key: 'id', header: 'Request', cell: (r) => (
      <div>
        <p className="font-mono text-xs font-medium text-slate-900">{r.id}</p>
        <p className="mt-0.5 text-xs text-slate-500" title={fmtDateTime(r.created_at)}>{fmtRelative(r.created_at)}</p>
      </div>
    ),
  },
  { key: 'customer', header: 'Customer', cell: (r) => <div className="min-w-0"><p className="truncate text-slate-900">{r.customer_name}</p><p className="truncate text-xs text-slate-500">{r.vehicle_type} · <span className="font-mono">{r.vehicle_number}</span></p></div> },
  { key: 'cat', header: 'Category', hideBelow: 'md', cell: (r) => <div className="flex flex-col items-start gap-1"><span className="text-slate-700">{r.category}</span>{r.priority !== 'normal' && <PriorityBadge priority={r.priority} />}</div> },
  { key: 'loc', header: 'Location', hideBelow: 'xl', cell: (r) => <p className="max-w-56 truncate text-xs text-slate-600" title={r.address ?? ''}>{r.address ?? r.city}</p> },
  { key: 'mech', header: 'Mechanic', hideBelow: 'lg', cell: (r) => r.mechanic_name ? <span className="text-slate-700">{r.mechanic_name}</span> : r.waiting_long ? <span className="text-xs font-medium text-red-600">Unassigned, waiting long</span> : <span className="text-xs text-slate-400">Unassigned</span> },
  { key: 'status', header: 'Status', cell: (r) => <RequestStatusBadge status={r.status} /> },
];

export default function RequestsListPage({ group }: { group: Group }) {
  const navigate = useNavigate();
  const { meta } = useAuth();
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<Paged<RequestRow> & { counts: Record<Group, number> }>(
    `/requests${qs({ ...values, group, page, pageSize: 20 })}`,
  );
  const statusOptions = GROUP_STATUSES[group];
  const [title, desc] = TITLES[group];

  return (
    <>
      <PageHeader title={title} description={desc} />
      <Card>
        <Tabs label="Request group" value={group} onChange={(v) => navigate(v === 'all' ? '/requests' : `/requests/${v}`)}
          tabs={[
            { value: 'all', label: 'All', count: data?.counts.all },
            { value: 'active', label: 'Active', count: data?.counts.active },
            { value: 'completed', label: 'Completed', count: data?.counts.completed },
            { value: 'cancelled', label: 'Cancelled', count: data?.counts.cancelled },
          ]} />
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search ID, customer, vehicle, mechanic" className="sm:w-72" />
          {statusOptions.length > 0 && (
            <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-44">
              <option value="">All statuses</option>
              {statusOptions.map((s) => <option key={s} value={s}>{REQUEST_STATUS_LABEL[s]}</option>)}
            </Select>
          )}
          <Select value={values.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category" className="sm:w-52">
            <option value="">All categories</option>
            {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={values.city} onChange={(e) => set({ city: e.target.value })} aria-label="City" className="sm:w-44">
            <option value="">All cities</option>
            {data?.filters?.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select value={values.priority} onChange={(e) => set({ priority: e.target.value })} aria-label="Priority" className="sm:w-36">
            <option value="">Any priority</option>
            <option value="emergency">Emergency</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
          </Select>
          <div className="flex items-center gap-2">
            <Input type="date" value={values.from} max={values.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label="From date" className="w-40" />
            <span className="text-xs text-slate-400">to</span>
            <Input type="date" value={values.to} min={values.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label="To date" className="w-40" />
          </div>
          {group !== 'completed' && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={values.unassigned === '1'} onChange={(e) => set({ unassigned: e.target.checked ? '1' : '' })}
                className="size-4 rounded border-slate-300" /> Unassigned only
            </label>
          )}
          {group !== 'completed' && group !== 'cancelled' && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={values.waiting === '1'} onChange={(e) => set({ waiting: e.target.checked ? '1' : '' })}
                className="size-4 rounded border-slate-300" /> Waiting too long for a mechanic
            </label>
          )}
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton />
          : data.items.length === 0 ? (
            <EmptyState icon={<ClipboardList className="size-5" />} title={active ? 'No requests match these filters' : 'No requests here'}
              description={active ? 'Try a different search or clear the filters.' : group === 'active' ? 'There are no requests in progress right now.' : undefined}
              action={active ? <Button size="sm" onClick={clear}>Clear filters</Button> : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(r) => r.id} rowHref={(r) => `/requests/${r.id}`} dim={loading} caption={title} />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
    </>
  );
}
