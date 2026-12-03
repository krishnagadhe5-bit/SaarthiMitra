import { History, Send } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useFilters } from '../../hooks/useFilters';
import { qs } from '../../lib/api';
import { fmtDateTime, fmtNumber, fmtRelative } from '../../lib/format';
import type { NotificationKind, NotificationRow, Paged } from '../../lib/types';
import { Badge, ButtonLink, Card, Select, type Tone } from '../../components/ui/primitives';
import { FilterBar, PageHeader } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';

export const KIND_BADGE: Record<NotificationKind, [Tone, string]> = {
  general: ['neutral', 'General'], service: ['blue', 'Service'], emergency: ['red', 'Emergency'],
};

export function DeliveryCell({ n }: { n: Pick<NotificationRow, 'awaiting' | 'delivered' | 'failed' | 'recipient_count'> }) {
  if (n.awaiting === n.recipient_count) return <Badge tone="amber">Awaiting provider</Badge>;
  return (
    <span className="text-xs text-slate-600 tabular">
      {fmtNumber(n.delivered)} delivered{n.failed ? <span className="text-red-600"> · {fmtNumber(n.failed)} failed</span> : null}
      {n.awaiting ? <span className="text-slate-400"> · {fmtNumber(n.awaiting)} pending</span> : null}
    </span>
  );
}

const columns: Column<NotificationRow>[] = [
  {
    key: 'title', header: 'Notification', cell: (n) => (
      <div className="min-w-0 max-w-md">
        <p className="truncate font-medium text-slate-900">{n.title}</p>
        <p className="truncate text-xs text-slate-500">{n.body}</p>
      </div>
    ),
  },
  { key: 'kind', header: 'Type', cell: (n) => <Badge tone={KIND_BADGE[n.kind][0]}>{KIND_BADGE[n.kind][1]}</Badge> },
  { key: 'audience', header: 'Audience', hideBelow: 'md', cell: (n) => <div className="text-xs"><p className="text-slate-700">{n.audience_label}</p><p className="text-slate-400 tabular">{fmtNumber(n.recipient_count)} recipients</p></div> },
  { key: 'delivery', header: 'Delivery', hideBelow: 'sm', cell: (n) => <DeliveryCell n={n} /> },
  { key: 'sent', header: 'Created', hideBelow: 'lg', cell: (n) => <div className="text-xs"><p className="text-slate-700" title={fmtDateTime(n.created_at)}>{fmtRelative(n.created_at)}</p><p className="text-slate-400">{n.sender_name ?? '—'}</p></div> },
];

export default function HistoryPage() {
  const { values, page, set } = useFilters(['kind'] as const);
  const { data, error, loading, reload } = useApi<Paged<NotificationRow> & { providerConfigured: boolean }>(`/notifications${qs({ ...values, page, pageSize: 20 })}`);

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Communication' }, { label: 'Notification History' }]} title="Notification history"
        description="Every notification created from this dashboard, with its delivery status."
        actions={<ButtonLink to="/notifications" variant="primary" icon={<Send className="size-4" />}>New notification</ButtonLink>} />
      <Card>
        <FilterBar>
          <Select value={values.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Type" className="sm:w-44">
            <option value="">All types</option>
            <option value="general">General</option>
            <option value="service">Service</option>
            <option value="emergency">Emergency</option>
          </Select>
          {data && !data.providerConfigured && <p className="text-xs text-slate-500 sm:ml-auto">No delivery provider connected. Nothing has been delivered.</p>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={5} />
          : data.items.length === 0 ? (
            <EmptyState icon={<History className="size-5" />} title={values.kind ? 'No notifications of this type' : 'No notifications yet'}
              action={<ButtonLink to="/notifications" size="sm">Create one</ButtonLink>} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(n) => n.id} rowHref={(n) => `/notifications/history/${n.id}`} dim={loading} caption="Notifications" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
    </>
  );
}
