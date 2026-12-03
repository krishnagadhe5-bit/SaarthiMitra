import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LifeBuoy, MessageSquareWarning, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import type { Paged, SupportMeta, TicketRow, TicketStatus, TicketType } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Avatar, Button, Card, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { TicketPriorityBadge, TicketStatusBadge } from '../../components/ui/StatusBadge';
import { NewTicketDialog } from './NewTicketDialog';

const KEYS = ['status', 'q', 'category', 'priority', 'assigned', 'sort'] as const;
type Tab = 'unresolved' | TicketStatus | 'all';

const COPY: Record<TicketType, { title: string; description: string; base: string; icon: typeof LifeBuoy }> = {
  complaint: {
    title: 'Complaints', base: '/support/complaints', icon: MessageSquareWarning,
    description: 'Complaints about mechanics, delays, payments and service quality.',
  },
  support: {
    title: 'Support Tickets', base: '/support/tickets', icon: LifeBuoy,
    description: 'Account, app and request help raised by customers.',
  },
};

export default function TicketsListPage({ type }: { type: TicketType }) {
  const copy = COPY[type];
  const { can } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const { values, page, set, clear } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const tab = (values.status || 'unresolved') as Tab;
  const { data: meta } = useApi<SupportMeta>('/support/meta');
  const { data, error, loading, reload } = useApi<Paged<TicketRow> & { counts: Record<string, number> }>(
    `/support/tickets${qs({ type, ...values, status: tab === 'all' ? '' : tab, page, pageSize: 20 })}`);
  const filtered = !!(values.q || values.category || values.priority || values.assigned);
  const cats = meta?.categories[type] ?? {};

  const columns: Column<TicketRow>[] = [
    {
      key: 'subject', header: 'Ticket', cell: (t) => (
        <div className="min-w-0 max-w-md">
          <p className="truncate font-medium text-slate-900">{t.subject}</p>
          <p className="text-xs text-slate-500"><span className="tabular">{t.id}</span> · {cats[t.category] ?? t.category}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', hideBelow: 'md', cell: (t) => <div className="text-xs"><p className="text-slate-700">{t.customer_name}</p>{t.request_id && <p className="tabular text-slate-400">{t.request_id}</p>}</div> },
    { key: 'priority', header: 'Priority', hideBelow: 'sm', cell: (t) => <TicketPriorityBadge priority={t.priority} /> },
    {
      key: 'assignee', header: 'Assigned to', hideBelow: 'lg', cell: (t) => t.assignee_name
        ? <span className="flex items-center gap-2 text-xs text-slate-700"><Avatar name={t.assignee_name} className="size-6 text-[10px]" />{t.assignee_name}</span>
        : <span className="text-xs text-amber-700">Unassigned</span>,
    },
    { key: 'updated', header: 'Updated', hideBelow: 'xl', cell: (t) => <span className="text-xs text-slate-500" title={fmtDateTime(t.updated_at)}>{fmtRelative(t.updated_at)}</span> },
    { key: 'status', header: 'Status', cell: (t) => <TicketStatusBadge status={t.status} /> },
  ];

  const counts = data?.counts;
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'unresolved', label: 'Unresolved', count: counts?.unresolved },
    { value: 'open', label: 'Open', count: counts?.open },
    { value: 'in_progress', label: 'In Progress', count: counts?.in_progress },
    { value: 'waiting', label: 'Waiting', count: counts?.waiting },
    { value: 'resolved', label: 'Resolved', count: counts?.resolved },
    { value: 'closed', label: 'Closed', count: counts?.closed },
    { value: 'all', label: 'All' },
  ];
  const Icon = copy.icon;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Customer Support' }, { label: copy.title }]} title={copy.title} description={copy.description}
        actions={can('support.manage') && (
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            {type === 'complaint' ? 'Log complaint' : 'New ticket'}
          </Button>
        )} />
      <Card>
        <Tabs label="Ticket status" tabs={tabs} value={tab} onChange={(v) => set({ status: v === 'unresolved' ? '' : v })} />
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search subject, customer, phone, ticket or request ID" className="sm:w-80" />
          <Select value={values.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category" className="sm:w-48">
            <option value="">All categories</option>
            {Object.entries(cats).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={values.priority} onChange={(e) => set({ priority: e.target.value })} aria-label="Priority" className="sm:w-36">
            <option value="">Any priority</option>
            <option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option>
          </Select>
          <Select value={values.assigned} onChange={(e) => set({ assigned: e.target.value })} aria-label="Assignee" className="sm:w-48">
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
            {meta?.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Select value={values.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="sm:w-44">
            <option value="">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="updated">Recently updated</option>
            <option value="priority">Priority</option>
          </Select>
          {(filtered || values.sort) && <Button variant="ghost" size="sm" onClick={() => { clear(); if (tab !== 'unresolved') set({ status: tab }); }}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={5} />
          : data.items.length === 0 ? (
            <EmptyState icon={<Icon className="size-5" />}
              title={filtered ? 'No tickets match these filters' : tab === 'unresolved' ? 'Nothing waiting. Every ticket is resolved' : 'No tickets here'}
              description={filtered ? 'Try a different search or clear the filters.' : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(t) => t.id} rowHref={(t) => `${copy.base}/${t.id}`} dim={loading} caption={copy.title} />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
      {meta && (
        <NewTicketDialog open={creating} onClose={() => setCreating(false)} type={type} meta={meta}
          onCreated={(id, t) => navigate(`${COPY[t].base}/${id}`)} />
      )}
    </>
  );
}
