import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Plus, Receipt } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { fmtDateTime, fmtINR, fmtNumber } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, Card, DescriptionList, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { StatTile } from '../../components/ui/StatTile';
import { DateRange, DownloadLink, daysAgo } from '../../components/ui/DateRange';
import { FinanceNotice, METHOD_LABEL, TxStatusBadge } from './shared';
import { RecordPaymentDialog } from './RecordPaymentDialog';

interface Tx {
  id: string; request_id: string; amount_paise: number; method: string; collected_by: 'platform' | 'mechanic'; status: 'success' | 'failed' | 'refunded';
  reference: string | null; commission_paise: number; commission_bp: number; received_at: string; recorded_at: string; is_demo: number;
  expected_paise: number | null; mismatch: boolean; mismatch_reason: string | null;
  mechanic_id: number; mechanic_name: string; customer_name: string; city: string | null; category: string; recorded_by_name: string | null;
}
interface TxDetail extends Tx { note: string | null; failure_reason: string | null; refund_reason: string | null; refunded_at: string | null; refunded_by_name: string | null }
interface List { items: Tx[]; total: number; page: number; pageSize: number; totals: { success_paise: number; refunded_paise: number; failed: number; mismatches: number }; commissionPercent: number | null }

const KEYS = ['q', 'status', 'method', 'collectedBy', 'from', 'to'] as const;

export default function TransactionsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const manage = can('finance.manage');
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const query = qs({ ...values, page, pageSize: 20 });
  const { data, error, loading, reload } = useApi<List>(`/finance/transactions${query}`);
  const [recording, setRecording] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const detail = useApi<TxDetail>(viewId ? `/finance/transactions/${viewId}` : null);
  const [refunding, setRefunding] = useState<TxDetail | null>(null);

  const columns: Column<Tx>[] = [
    { key: 'id', header: 'Payment', cell: (t) => <div><p className="font-medium text-slate-900 tabular">{t.id}</p><p className="text-xs text-slate-500 tabular">{t.request_id}</p></div> },
    { key: 'when', header: 'Paid at', hideBelow: 'md', cell: (t) => <span className="text-xs text-slate-600">{fmtDateTime(t.received_at)}</span> },
    { key: 'mech', header: 'Mechanic', hideBelow: 'lg', cell: (t) => <div className="text-xs"><p className="text-slate-700">{t.mechanic_name}</p><p className="text-slate-400">{t.category}</p></div> },
    { key: 'amount', header: 'Amount', className: 'text-right', cell: (t) => <div className="text-right"><span className="font-medium tabular text-slate-900">{fmtINR(t.amount_paise)}</span>{t.mismatch && t.expected_paise != null && <p className="text-xs text-amber-700" title={t.mismatch_reason ?? undefined}>Mechanic report {fmtINR(t.expected_paise)}</p>}</div> },
    { key: 'comm', header: 'Commission', className: 'text-right', hideBelow: 'sm', cell: (t) => <span className="tabular text-slate-600">{t.status === 'success' ? fmtINR(t.commission_paise) : '—'}</span> },
    { key: 'method', header: 'Method', hideBelow: 'md', cell: (t) => <div className="text-xs"><p className="text-slate-700">{METHOD_LABEL[t.method]}</p><p className="text-slate-400">{t.collected_by === 'mechanic' ? 'to mechanic' : 'to SaarthiMitra'}</p></div> },
    { key: 'status', header: 'Status', cell: (t) => <span className="flex items-center gap-1.5"><TxStatusBadge status={t.status} />{t.is_demo ? <Badge tone="amber">Demo</Badge> : null}</span> },
    { key: 'view', header: <span className="sr-only">Details</span>, className: 'text-right', cell: (t) => <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => setViewId(t.id)} aria-label={`View ${t.id}`} /> },
  ];

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Finance' }, { label: 'Transactions' }]} title="Transactions" description="Payments recorded against completed assistance requests."
        actions={<>
          <DownloadLink href={`/finance/transactions/export${qs(values)}`} disabled={!data?.total}>Export CSV</DownloadLink>
          {manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setRecording(true)} disabled={data?.commissionPercent == null} title={data?.commissionPercent == null ? 'Set the platform commission in Settings first' : undefined}>Record payment</Button>}
        </>} />
      <FinanceNotice commissionPercent={data?.commissionPercent} />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatTile label={active ? 'Received (filtered)' : 'Received'} value={data && fmtINR(data.totals.success_paise)} />
        <StatTile label="Refunded" value={data && fmtINR(data.totals.refunded_paise)} />
        <StatTile label="Failed attempts" value={data && fmtNumber(data.totals.failed)} />
        <StatTile label="Differ from mechanic report" value={data && fmtNumber(data.totals.mismatches)} tone={data && data.totals.mismatches > 0 ? 'warn' : undefined} hint="Recorded amount is not what the mechanic charged" />
      </div>

      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search payment, request or mechanic" className="sm:w-72" />
          <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-36">
            <option value="">Any status</option><option value="success">Received</option><option value="refunded">Refunded</option><option value="failed">Failed</option>
          </Select>
          <Select value={values.method} onChange={(e) => set({ method: e.target.value })} aria-label="Method" className="sm:w-40">
            <option value="">Any method</option>{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={values.collectedBy} onChange={(e) => set({ collectedBy: e.target.value })} aria-label="Received by" className="sm:w-52">
            <option value="">Received by anyone</option><option value="platform">SaarthiMitra</option><option value="mechanic">Mechanic</option>
          </Select>
          {(values.from || values.to)
            ? <DateRange from={values.from} to={values.to} defaultDays={30} onChange={(v) => set({ from: v.from || daysAgo(29), to: v.to })} />
            : <Button size="sm" variant="ghost" onClick={() => set({ from: daysAgo(29) })}>Filter by date</Button>}
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={6} />
          : data.items.length === 0 ? (
            <EmptyState icon={<Receipt className="size-5" />} title={active ? 'No payments match these filters' : 'No payments recorded yet'}
              description={active ? undefined : 'Payments appear here once finance staff record them. No payment gateway feeds this list automatically.'}
              action={!active && manage && data.commissionPercent != null ? <Button size="sm" variant="primary" onClick={() => setRecording(true)}>Record the first payment</Button> : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(t) => t.id} dim={loading} caption="Transactions" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>

      {data?.commissionPercent != null && <RecordPaymentDialog open={recording} onClose={() => setRecording(false)} commissionPercent={data.commissionPercent} onDone={reload} />}

      <Modal open={!!viewId} onClose={() => setViewId(null)} title={viewId ?? ''} size="md"
        footer={detail.data && manage && detail.data.status === 'success'
          ? <Button variant="danger-soft" onClick={() => setRefunding(detail.data!)}>Mark as refunded</Button> : undefined}>
        {detail.error ? <ErrorState error={detail.error} compact /> : !detail.data ? <p className="text-sm text-slate-500">Loading…</p> : (
          <DescriptionList items={[
            { label: 'Status', value: <TxStatusBadge status={detail.data.status} /> },
            { label: 'Amount', value: fmtINR(detail.data.amount_paise) },
            ...(detail.data.mismatch && detail.data.expected_paise != null ? [{ label: 'Mechanic report', value: `${fmtINR(detail.data.expected_paise)} · reason for the difference: ${detail.data.mismatch_reason ?? '—'}` }] : []),
            { label: 'Commission', value: detail.data.status === 'success' ? `${fmtINR(detail.data.commission_paise)} (${detail.data.commission_bp / 100}%)` : '—' },
            { label: 'Method', value: `${METHOD_LABEL[detail.data.method]} · received by ${detail.data.collected_by === 'mechanic' ? 'mechanic' : 'SaarthiMitra'}` },
            { label: 'Reference', value: detail.data.reference },
            { label: 'Paid at', value: fmtDateTime(detail.data.received_at) },
            { label: 'Request', value: can('requests.view') ? <Link to={`/requests/${detail.data.request_id}`} className="text-accent-600 hover:underline">{detail.data.request_id}</Link> : detail.data.request_id },
            { label: 'Mechanic', value: detail.data.mechanic_name },
            { label: 'Customer', value: detail.data.customer_name },
            ...(detail.data.failure_reason ? [{ label: 'Failure reason', value: detail.data.failure_reason }] : []),
            ...(detail.data.refund_reason ? [{ label: 'Refund', value: `${detail.data.refund_reason} · ${detail.data.refunded_by_name ?? ''}, ${fmtDateTime(detail.data.refunded_at)}` }] : []),
            ...(detail.data.note ? [{ label: 'Note', value: detail.data.note }] : []),
            { label: 'Recorded', value: `${detail.data.recorded_by_name ?? '—'}, ${fmtDateTime(detail.data.recorded_at)}` },
          ]} />
        )}
      </Modal>

      <ConfirmDialog open={!!refunding} onClose={() => setRefunding(null)} tone="danger" confirmLabel="Mark refunded"
        title={`Refund ${refunding ? fmtINR(refunding.amount_paise) : ''}?`}
        description="Record that this money was returned to the customer. This does not move any money itself: make the refund first, then record it here. Revenue (in the month the payment was received) and the mechanic's balance are adjusted. If SaarthiMitra already paid the mechanic, they are told they now owe the difference."
        reason={{ label: 'Reason', required: true, minLength: 5, placeholder: 'e.g. Customer charged twice; refunded by UPI, UTR 4521…' }}
        onConfirm={async (reason) => {
          await api(`/finance/transactions/${refunding!.id}/refund`, { method: 'POST', body: { reason } });
          toast.success('Refund recorded', refunding!.id);
          detail.reload(); reload();
        }} />
    </>
  );
}
