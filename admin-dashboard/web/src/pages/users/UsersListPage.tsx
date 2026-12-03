import { Users } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDate, fmtNumber, fmtRelative } from '../../lib/format';
import type { Paged, UserRow } from '../../lib/types';
import { Avatar, Button, Card, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { AccountBadge } from '../../components/ui/StatusBadge';

const KEYS = ['q', 'status', 'city', 'sort'] as const;

const columns: Column<UserRow>[] = [
  {
    key: 'name', header: 'Customer', cell: (u) => (
      <div className="flex items-center gap-3">
        <Avatar name={u.name} />
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{u.name}</p>
          <p className="text-xs text-slate-500">ID {u.id}</p>
        </div>
      </div>
    ),
  },
  { key: 'contact', header: 'Contact', hideBelow: 'md', cell: (u) => <div className="text-xs text-slate-600 tabular"><p>{u.phone}</p><p className="text-slate-400">{u.email ?? '—'}</p></div> },
  { key: 'city', header: 'City', hideBelow: 'lg', cell: (u) => <span className="text-slate-600">{u.city ?? '—'}</span> },
  { key: 'vehicle', header: 'Vehicle', hideBelow: 'xl', cell: (u) => <span className="text-slate-600">{u.vehicle_type ?? '—'}</span> },
  { key: 'requests', header: 'Requests', className: 'text-right', cell: (u) => <span className="tabular text-slate-700">{fmtNumber(u.request_count)}</span> },
  { key: 'registered', header: 'Registered', hideBelow: 'sm', cell: (u) => <div className="text-xs"><p className="text-slate-700">{fmtDate(u.registered_at)}</p><p className="text-slate-400">Active {fmtRelative(u.last_active_at)}</p></div> },
  { key: 'status', header: 'Status', cell: (u) => <AccountBadge status={u.status} blocked={u.blocked} /> },
];

export default function UsersListPage() {
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<Paged<UserRow>>(`/users${qs({ ...values, page, pageSize: 20 })}`);

  return (
    <>
      <PageHeader title="Customers" description="Everyone registered on the SaarthiMitra customer app." />
      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search name, phone, email, vehicle or ID" className="sm:w-80" />
          <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Account status" className="sm:w-40">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="blocked">Blocked</option>
          </Select>
          <Select value={values.city} onChange={(e) => set({ city: e.target.value })} aria-label="City" className="sm:w-52">
            <option value="">All cities</option>
            {data?.filters?.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select value={values.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="sm:w-48">
            <option value="">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="requests">Most requests</option>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton />
          : data.items.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title={active ? 'No customers match these filters' : 'No customers yet'}
              description={active ? 'Try a different search or clear the filters.' : 'Customers appear here once they register.'}
              action={active ? <Button size="sm" onClick={clear}>Clear filters</Button> : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(u) => u.id} rowHref={(u) => `/users/${u.id}`} dim={loading} caption="Customers" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
      <p className="mt-3 text-xs text-slate-400">Contact details are partially hidden in lists. Open a profile to see them in full.</p>
    </>
  );
}
