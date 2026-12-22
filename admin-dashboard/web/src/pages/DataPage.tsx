import { useState } from 'react';
import { Database, Trash2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useFilters } from '../hooks/useFilters';
import { Button, Card, CardHeader, Field, Input, Select } from '../components/ui/primitives';
import { PageHeader } from '../components/ui/Layout';
import { DataTable, type Column } from '../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/States';
import { ConfirmDialog } from '../components/ui/Modal';
import { DownloadLink } from '../components/ui/DateRange';
import { useToast } from '../components/ui/Toast';

interface Options {
  drivers: { id: number; name: string; phone: string }[];
  mechanics: { id: number; name: string; business_name: string | null; phone: string }[];
}
interface Day { day: string; requests: number; completed: number; cancelled: number; active: number; amount: number; newDrivers: number; newMechanics: number }
interface Summary {
  range: { from: string; to: string };
  totals: { requests: number; completed: number; cancelled: number; drivers: number; mechanics: number; amount: number; requestsWithPayments: number };
  daily: Day[];
}
type Target = 'requests' | 'driver' | 'mechanic';

const KEYS = ['from', 'to', 'userId', 'mechanicId'] as const;
// Days are India days on the server; the browser's own date is used so "today" is today for the team.
const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => localYmd(new Date());
const daysAgo = (n: number) => localYmd(new Date(Date.now() - n * 86_400_000));
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtDay = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export default function DataPage() {
  const { values, set, clear, active } = useFilters(KEYS);
  const toast = useToast();
  const from = values.from || daysAgo(29);
  const to = values.to || today();
  const query = qs({ from, to, userId: values.userId, mechanicId: values.mechanicId });
  const options = useApi<Options>('/data/options');
  const { data, error, loading, reload } = useApi<Summary>(`/data/summary${query}`);
  const [target, setTarget] = useState<Target | null>(null);

  const driver = options.data?.drivers.find((d) => String(d.id) === values.userId);
  const mechanic = options.data?.mechanics.find((m) => String(m.id) === values.mechanicId);
  const busyDays = (data?.daily ?? []).filter((d) => d.requests || d.newDrivers || d.newMechanics);

  const columns: Column<Day>[] = [
    { key: 'day', header: 'Date', cell: (d) => <span className="whitespace-nowrap text-sm font-medium text-slate-900">{fmtDay(d.day)}</span> },
    { key: 'requests', header: 'Requests', className: 'text-right', cell: (d) => d.requests },
    { key: 'completed', header: 'Completed', className: 'text-right', cell: (d) => d.completed },
    { key: 'cancelled', header: 'Cancelled', className: 'text-right', hideBelow: 'sm', cell: (d) => d.cancelled },
    { key: 'active', header: 'Still open', className: 'text-right', hideBelow: 'sm', cell: (d) => d.active },
    { key: 'amount', header: 'Amount charged', className: 'text-right', hideBelow: 'md', cell: (d) => (d.amount ? rupees(d.amount) : '—') },
    { key: 'drivers', header: 'New drivers', className: 'text-right', hideBelow: 'md', cell: (d) => d.newDrivers },
    { key: 'mechanics', header: 'New mechanics', className: 'text-right', hideBelow: 'md', cell: (d) => d.newMechanics },
  ];

  const scope = `${fmtDay(from)} to ${fmtDay(to)}${driver ? `, driver ${driver.name}` : ''}${mechanic ? `, mechanic ${mechanic.name}` : ''}`;
  const dialogs: Record<Target, { title: string; description: string; label: string }> = {
    requests: {
      title: `Delete ${data?.totals.requests ?? 0} request${data?.totals.requests === 1 ? '' : 's'}?`,
      description: `Every request raised ${scope} will be deleted for good, with its timeline, photos and rating. This cannot be undone.${data?.totals.requestsWithPayments ? ` ${data.totals.requestsWithPayments} with recorded payments will be kept.` : ''}`,
      label: 'Delete requests',
    },
    driver: {
      title: `Delete ${driver?.name ?? 'this truck driver'}?`,
      description: `The account, trucks, uploaded documents, complaints and every request this driver ever raised will be deleted for good. The driver would have to register again in the app. This cannot be undone.`,
      label: 'Delete truck driver',
    },
    mechanic: {
      title: `Delete ${mechanic?.name ?? 'this mechanic'}?`,
      description: `The account, documents and ratings will be deleted for good. Past requests are kept, without a mechanic. The mechanic would have to register again in the app. This cannot be undone.`,
      label: 'Delete mechanic',
    },
  };

  const remove = async (confirm: string) => {
    const r = await api<{ message: string }>('/data/delete', {
      method: 'POST', body: { what: target, from, to, userId: values.userId || undefined, mechanicId: values.mechanicId || undefined, confirm },
    });
    toast.success('Deleted', r.message);
    if (target === 'driver') set({ userId: '' });
    if (target === 'mechanic') set({ mechanicId: '' });
    options.reload();
    reload();
  };

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'System' }, { label: 'Data export & delete' }]} title="Data export & delete"
        description="Choose dates, a truck driver or a mechanic. The same choice is used for the day-by-day view, the Excel download and deletion."
        actions={<DownloadLink href={`/data/export.xlsx${query}`}>Download Excel</DownloadLink>} />

      <Card className="mb-4">
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From" htmlFor="data-from"><Input id="data-from" type="date" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value })} /></Field>
          <Field label="To" htmlFor="data-to"><Input id="data-to" type="date" value={to} min={from} max={today()} onChange={(e) => e.target.value && set({ to: e.target.value })} /></Field>
          <Field label="Truck driver" htmlFor="data-driver">
            <Select id="data-driver" className="w-full" value={values.userId} onChange={(e) => set({ userId: e.target.value })}>
              <option value="">All truck drivers</option>
              {(options.data?.drivers ?? []).map((d) => <option key={d.id} value={d.id}>{d.name} · {d.phone}</option>)}
            </Select>
          </Field>
          <Field label="Mechanic" htmlFor="data-mechanic">
            <Select id="data-mechanic" className="w-full" value={values.mechanicId} onChange={(e) => set({ mechanicId: e.target.value })}>
              <option value="">All mechanics</option>
              {(options.data?.mechanics ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.business_name ? ` · ${m.business_name}` : ''}</option>)}
            </Select>
          </Field>
        </div>
        {active && <div className="px-5 pb-4"><Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button></div>}
      </Card>

      <Card className="mb-4">
        <CardHeader title="Day by day"
          description={data ? `${data.totals.requests} requests (${data.totals.completed} completed, ${data.totals.cancelled} cancelled) · ${rupees(data.totals.amount)} charged · ${data.totals.drivers} truck drivers · ${data.totals.mechanics} mechanics` : 'Loading…'} />
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={5} />
          : busyDays.length === 0 ? <EmptyState icon={<Database className="size-5" />} title="Nothing in this period" description="No requests or registrations match these dates and filters." />
          : <DataTable columns={columns} rows={busyDays} rowKey={(d) => d.day} dim={loading} caption="Activity for each day, newest first" />}
        {data && busyDays.length > 0 && busyDays.length < data.daily.length && (
          <p className="px-5 pb-4 text-xs text-slate-500">Days with no activity are hidden here. The Excel file lists every day.</p>
        )}
      </Card>

      <Card className="ring-red-200">
        <CardHeader title="Delete data" description="Permanent. Each deletion asks you to type DELETE and is written to the audit log. Records with recorded payments, and requests still in progress, are never deleted here." />
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">Requests in this view</p>
              <p className="text-xs text-slate-600">{data ? `${data.totals.requests} request${data.totals.requests === 1 ? '' : 's'} raised ${scope}.` : 'Loading…'}</p>
            </div>
            <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={!data?.totals.requests} onClick={() => setTarget('requests')}>Delete requests</Button>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">Truck driver account</p>
              <p className="text-xs text-slate-600">{driver ? `${driver.name} (${driver.phone}), with all trucks, documents and requests.` : 'Choose a truck driver above to delete that account.'}</p>
            </div>
            <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={!driver} onClick={() => setTarget('driver')}>Delete truck driver</Button>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">Mechanic account</p>
              <p className="text-xs text-slate-600">{mechanic ? `${mechanic.name}${mechanic.business_name ? ` (${mechanic.business_name})` : ''}, with documents and ratings. Past requests are kept.` : 'Choose a mechanic above to delete that account.'}</p>
            </div>
            <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={!mechanic} onClick={() => setTarget('mechanic')}>Delete mechanic</Button>
          </li>
        </ul>
      </Card>

      <ConfirmDialog open={target != null} onClose={() => setTarget(null)} onConfirm={remove} tone="danger"
        title={target ? dialogs[target].title : ''} description={target ? dialogs[target].description : ''} confirmLabel={target ? dialogs[target].label : 'Delete'}
        reason={{ label: 'Type DELETE to confirm', required: true, placeholder: 'DELETE' }} />
    </>
  );
}
