import { Wallet } from 'lucide-react';
import { qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { fmtDate, fmtINR, fmtNumber } from '../../lib/format';
import { Badge, Button, Card } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { StatTile } from '../../components/ui/StatTile';
import { FinanceNotice } from './shared';

export interface Balance {
  id: number; name: string; city: string | null; is_demo: number; owed_to_mechanic: number; owed_by_mechanic: number;
  paid_to_mechanic: number; received_from_mechanic: number; payments: number; last_settled_at: string | null; balance: number;
}

export function BalanceText({ balance }: { balance: number }) {
  if (balance > 0) return <span className="font-medium text-slate-900">We owe {fmtINR(balance)}</span>;
  if (balance < 0) return <span className="font-medium text-slate-900">Owes us {fmtINR(-balance)}</span>;
  return <Badge tone="green">Settled</Badge>;
}

export default function PayoutsPage() {
  const { values, set, clear, active } = useFilters(['q', 'filter'] as const);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<{ items: Balance[]; totals: { payable: number; receivable: number } }>(`/finance/balances${qs(values)}`);
  const settings = useApi<{ items: { key: string; value: string | null }[] }>('/settings');
  const commission = settings.data ? settings.data.items.find((s) => s.key === 'commission_percent')?.value ?? null : undefined;

  const columns: Column<Balance>[] = [
    { key: 'name', header: 'Mechanic', cell: (m) => <div><p className="font-medium text-slate-900">{m.name} {m.is_demo ? <Badge tone="amber" className="ml-1">Demo</Badge> : null}</p><p className="text-xs text-slate-500">{m.city ?? '—'}</p></div> },
    { key: 'payments', header: 'Payments', className: 'text-right', hideBelow: 'md', cell: (m) => <span className="tabular">{fmtNumber(m.payments)}</span> },
    { key: 'due', header: 'Earned via platform', className: 'text-right', hideBelow: 'lg', cell: (m) => <span className="tabular text-slate-600">{fmtINR(m.owed_to_mechanic)}</span> },
    { key: 'comm', header: 'Commission on cash jobs', className: 'text-right', hideBelow: 'lg', cell: (m) => <span className="tabular text-slate-600">{fmtINR(m.owed_by_mechanic)}</span> },
    { key: 'bal', header: 'Balance', className: 'text-right', cell: (m) => <BalanceText balance={m.balance} /> },
    { key: 'last', header: 'Last settled', hideBelow: 'md', cell: (m) => <span className="text-xs text-slate-500">{fmtDate(m.last_settled_at)}</span> },
  ];

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Finance' }, { label: 'Payouts' }]} title="Payouts & settlements"
        description="What SaarthiMitra owes each mechanic, and what mechanics owe in commission on jobs they were paid for directly." />
      <FinanceNotice commissionPercent={commission === undefined ? undefined : commission === null ? null : Number(commission)} />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatTile label="To pay mechanics" value={data && fmtINR(data.totals.payable)} hint="Sum of positive balances" />
        <StatTile label="To collect from mechanics" value={data && fmtINR(data.totals.receivable)} hint="Commission on cash jobs not yet settled" />
      </div>
      <Card>
        <Tabs label="Balance filter" value={(values.filter || 'all') as 'all' | 'owed' | 'owing' | 'settled'} onChange={(v) => set({ filter: v === 'all' ? '' : v })}
            tabs={[{ value: 'all', label: 'All' }, { value: 'owed', label: 'We owe' }, { value: 'owing', label: 'They owe' }, { value: 'settled', label: 'Settled' }]} />
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search mechanic" className="sm:w-64" />
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={5} />
          : data.items.length === 0 ? (
            <EmptyState icon={<Wallet className="size-5" />} title={active ? 'No mechanics match' : 'No balances yet'}
              description={active ? undefined : 'A mechanic appears here once a payment has been recorded for one of their jobs.'} />
          ) : <DataTable columns={columns} rows={data.items} rowKey={(m) => String(m.id)} rowHref={(m) => `/finance/payouts/${m.id}`} dim={loading} caption="Mechanic balances" />}
      </Card>
    </>
  );
}
