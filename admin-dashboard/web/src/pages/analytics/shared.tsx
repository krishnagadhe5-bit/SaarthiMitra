import { FlaskConical } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useFilters } from '../../hooks/useFilters';
import { Button, Select } from '../../components/ui/primitives';
import { DateRange } from '../../components/ui/DateRange';

export const REPORT_KEYS = ['from', 'to', 'city', 'category'] as const;
export const useReportFilters = () => useFilters(REPORT_KEYS);

export function ReportFilters({ cities }: { cities: string[] | undefined }) {
  const { meta } = useAuth();
  const { values, set, active } = useReportFilters();
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200/80 shadow-xs lg:flex-row lg:items-center lg:flex-wrap">
      <DateRange from={values.from} to={values.to} defaultDays={30} onChange={(v) => set({ ...v, city: values.city, category: values.category })} />
      <Select value={values.city} onChange={(e) => set({ ...values, city: e.target.value })} aria-label="City" className="lg:w-44">
        <option value="">All cities</option>
        {(cities ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
      </Select>
      <Select value={values.category} onChange={(e) => set({ ...values, category: e.target.value })} aria-label="Service" className="lg:w-56">
        <option value="">All services</option>
        {(meta?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      {active && <Button variant="ghost" size="sm" onClick={() => set({ from: '', to: '', city: '', category: '' })}>Reset</Button>}
    </div>
  );
}

export function DemoNote({ count, total }: { count: number; total: number }) {
  if (!count) return null;
  return (
    <div className="mb-6 flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
      <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p><span className="font-semibold">{count === total ? 'All' : `${count} of ${total}`} requests in this report are demo data.</span> Figures describe sample activity, not real operations.
        They will switch to real data automatically once the customer app syncs requests to the admin API.</p>
    </div>
  );
}
