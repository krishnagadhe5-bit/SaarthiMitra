import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useFilters, useSearchBox } from '../hooks/useFilters';
import { fmtDateTime } from '../lib/format';
import { Badge, Button, Card, DescriptionList, Select } from '../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/States';
import { Modal } from '../components/ui/Modal';
import { DateRange, DownloadLink } from '../components/ui/DateRange';

interface Row { id: number; action: string; entity_type: string | null; entity_id: string | null; summary: string; ip: string | null; created_at: string; has_details: boolean; staff_id: number | null; staff_name: string | null; staff_role: string | null }
interface Detail extends Row { staff_email: string | null; user_agent?: string | null; details: unknown }
interface Facets { actions: { action: string; n: number }[]; entityTypes: { type: string; n: number }[]; staff: { id: number; name: string }[] }

const KEYS = ['q', 'staffId', 'action', 'entityType', 'from', 'to'] as const;

export default function AuditLogsPage() {
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const facets = useApi<Facets>('/audit/facets');
  const { data, error, loading, reload } = useApi<{ items: Row[]; total: number; page: number; pageSize: number; range: { from: string; to: string } }>(`/audit${qs({ ...values, page, pageSize: 25 })}`);
  const [viewId, setViewId] = useState<number | null>(null);
  const detail = useApi<Detail>(viewId ? `/audit/${viewId}` : null);
  const prefixes = [...new Set((facets.data?.actions ?? []).map((a) => a.action.split('.')[0]))];

  const columns: Column<Row>[] = [
    { key: 'when', header: 'When', cell: (r) => <span className="whitespace-nowrap text-xs text-slate-600">{fmtDateTime(r.created_at)}</span> },
    { key: 'who', header: 'Staff', hideBelow: 'md', cell: (r) => <span className="text-sm text-slate-800">{r.staff_name ?? <span className="text-slate-400">System</span>}</span> },
    { key: 'action', header: 'Action', hideBelow: 'sm', cell: (r) => <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">{r.action}</code> },
    { key: 'summary', header: 'Summary', cell: (r) => <div className="max-w-lg"><p className="text-sm text-slate-900">{r.summary}</p>{r.entity_type && <p className="text-xs text-slate-400">{r.entity_type} {r.entity_id}</p>}</div> },
    { key: 'view', header: <span className="sr-only">Details</span>, className: 'text-right', cell: (r) => <Button size="sm" variant="ghost" onClick={() => setViewId(r.id)} aria-label={`Details for entry ${r.id}`}>Details</Button> },
  ];

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'System' }, { label: 'Audit logs' }]} title="Audit logs"
        description="Every change made through this dashboard, who made it and when. Entries can't be edited or deleted."
        actions={<DownloadLink href={`/audit/export${qs(values)}`} disabled={!data?.total}>Export CSV</DownloadLink>} />
      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search summary or record ID" className="sm:w-64" />
          <Select value={values.staffId} onChange={(e) => set({ staffId: e.target.value })} aria-label="Staff member" className="sm:w-44">
            <option value="">All staff</option>
            {(facets.data?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select value={values.action} onChange={(e) => set({ action: e.target.value })} aria-label="Action" className="sm:w-52">
            <option value="">All actions</option>
            {prefixes.map((p) => (
              <optgroup key={p} label={p}>
                <option value={`${p}.*`}>All {p} actions</option>
                {(facets.data?.actions ?? []).filter((a) => a.action.startsWith(`${p}.`)).map((a) => <option key={a.action} value={a.action}>{a.action}</option>)}
              </optgroup>
            ))}
          </Select>
          <Select value={values.entityType} onChange={(e) => set({ entityType: e.target.value })} aria-label="Record type" className="sm:w-40">
            <option value="">All records</option>
            {(facets.data?.entityTypes ?? []).map((t) => <option key={t.type} value={t.type}>{t.type}</option>)}
          </Select>
          <DateRange from={values.from} to={values.to} defaultDays={30} onChange={(v) => set(v)} />
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={4} />
          : data.items.length === 0 ? <EmptyState icon={<ScrollText className="size-5" />} title="No entries match" description="Try a longer date range or fewer filters." />
          : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(r) => r.id} dim={loading} caption="Audit log entries" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>

      <Modal open={viewId != null} onClose={() => setViewId(null)} title={`Audit entry #${viewId ?? ''}`} size="lg">
        {detail.error ? <ErrorState error={detail.error} compact /> : !detail.data ? <p className="text-sm text-slate-500">Loading…</p> : (
          <div className="space-y-4">
            <DescriptionList items={[
              { label: 'When', value: fmtDateTime(detail.data.created_at) },
              { label: 'Staff', value: detail.data.staff_name ? `${detail.data.staff_name} (${detail.data.staff_email}) · ${detail.data.staff_role}` : 'System' },
              { label: 'Action', value: <Badge>{detail.data.action}</Badge> },
              { label: 'Record', value: detail.data.entity_type ? `${detail.data.entity_type} ${detail.data.entity_id ?? ''}` : '—' },
              { label: 'Summary', value: detail.data.summary },
              { label: 'IP address', value: detail.data.ip },
            ]} />
            {detail.data.details != null && (
              <div>
                <p className="mb-1 text-xs font-medium text-slate-500">Details</p>
                <pre className="max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-800 ring-1 ring-slate-200">{JSON.stringify(detail.data.details, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
