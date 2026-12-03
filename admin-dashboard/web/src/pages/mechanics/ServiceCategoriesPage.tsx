import { Link } from 'react-router-dom';
import { AlertOctagon, ArrowRight } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { fmtNumber } from '../../lib/format';
import { Badge, Card, Skeleton } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState } from '../../components/ui/States';

interface Cat {
  id: string; name: string; description: string; is_emergency: boolean; active: boolean;
  verified_mechanics: number; total_requests: number; active_requests: number; completed_requests: number;
}

export default function ServiceCategoriesPage() {
  const { can } = useAuth();
  const { data, error, reload } = useApi<{ items: Cat[] }>('/categories');
  return (
    <>
      <PageHeader title="Service categories" description="The roadside assistance categories customers choose from, with mechanic coverage and demand." />
      {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {!data ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />) : data.items.map((c) => (
            <Card key={c.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-slate-900">{c.name}</h2>
                {c.is_emergency && <Badge tone="red" icon={<AlertOctagon className="size-3" />}>Emergency</Badge>}
              </div>
              <p className="mt-1 flex-1 text-sm text-slate-500">{c.description}</p>
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4">
                <div><dt className="text-[11px] text-slate-500">Verified mechanics</dt><dd className="text-lg font-semibold text-slate-900 tabular">{fmtNumber(c.verified_mechanics)}</dd></div>
                <div><dt className="text-[11px] text-slate-500">Active requests</dt><dd className="text-lg font-semibold text-slate-900 tabular">{fmtNumber(c.active_requests)}</dd></div>
                <div><dt className="text-[11px] text-slate-500">All requests</dt><dd className="text-lg font-semibold text-slate-900 tabular">{fmtNumber(c.total_requests)}</dd></div>
              </dl>
              {c.verified_mechanics === 0 && (
                <p className="mt-3 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">No verified mechanics offer this service.</p>
              )}
              <div className="mt-4 flex gap-4 text-xs font-medium">
                {can('mechanics.view') && <Link to={`/mechanics?category=${c.id}&verification=verified`} className="inline-flex items-center gap-1 text-accent-600 hover:text-accent-700">Mechanics <ArrowRight className="size-3" /></Link>}
                {can('requests.view') && <Link to={`/requests?category=${c.id}`} className="inline-flex items-center gap-1 text-accent-600 hover:text-accent-700">Requests <ArrowRight className="size-3" /></Link>}
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-slate-400">Categories are fixed platform configuration in this release. Editing them is planned with Settings in Phase 3.</p>
    </>
  );
}
