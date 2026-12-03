import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LifeBuoy, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { qs } from '../../lib/api';
import { fmtRelative } from '../../lib/format';
import type { Paged, SupportMeta, TicketRow } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, CardHeader } from '../../components/ui/primitives';
import { ErrorState } from '../../components/ui/States';
import { TicketStatusBadge } from '../../components/ui/StatusBadge';
import { NewTicketDialog } from './NewTicketDialog';

/** Complaints and tickets linked to a customer or a request. Renders nothing without support access. */
export function RelatedTickets({ customer, requestId }: { customer: { id: number; name: string }; requestId?: string }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const allowed = can('support.view');
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<Paged<TicketRow>>(allowed
    ? `/support/tickets${qs(requestId ? { requestId, pageSize: 10 } : { userId: customer.id, pageSize: 10 })}` : null);
  const meta = useApi<SupportMeta>(allowed && can('support.manage') ? '/support/meta' : null);
  if (!allowed) return null;
  const path = (t: TicketRow) => `/support/${t.type === 'complaint' ? 'complaints' : 'tickets'}/${t.id}`;

  return (
    <Card>
      <CardHeader title="Support tickets" description={requestId ? 'Complaints and tickets about this request' : undefined}
        actions={meta.data && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setOpen(true)}>{requestId ? 'Log complaint' : 'New ticket'}</Button>} />
      {error ? <ErrorState error={error} onRetry={reload} compact />
        : !data ? <p className="px-5 pb-5 text-sm text-slate-400">Loading…</p>
        : data.items.length === 0 ? <p className="flex items-center gap-2 px-5 pb-5 text-sm text-slate-500"><LifeBuoy className="size-4 text-slate-400" />None recorded</p>
        : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {data.items.map((t) => (
              <li key={t.id}>
                <Link to={path(t)} className="flex items-start justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{t.subject}</span>
                    <span className="text-xs text-slate-500"><span className="tabular">{t.id}</span> · {t.type === 'complaint' ? 'Complaint' : 'Support'} · {fmtRelative(t.created_at)}</span>
                  </span>
                  <TicketStatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      {data && data.total > data.items.length && <p className="border-t border-slate-100 px-5 py-2.5 text-xs text-slate-500">Showing {data.items.length} of {data.total}</p>}
      {meta.data && (
        <NewTicketDialog open={open} onClose={() => setOpen(false)} type={requestId ? 'complaint' : 'support'} meta={meta.data}
          preset={{ customer, requestId }} onCreated={(id, type) => navigate(`/support/${type === 'complaint' ? 'complaints' : 'tickets'}/${id}`)} />
      )}
    </Card>
  );
}
