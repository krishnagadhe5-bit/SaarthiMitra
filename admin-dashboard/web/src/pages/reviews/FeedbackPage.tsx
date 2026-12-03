import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Flag, FlagOff, MessageSquareText } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import type { Paged, ReviewRow } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, Card, Select, cx } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { Pagination } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { Stars } from '../mechanics/Stars';

const KEYS = ['q', 'rating', 'flagged', 'withComment', 'sort'] as const;

export default function FeedbackPage() {
  const { can } = useAuth();
  const toast = useToast();
  const moderate = can('reviews.moderate');
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<Paged<ReviewRow>>(`/reviews${qs({ ...values, page, pageSize: 20 })}`);
  const [target, setTarget] = useState<ReviewRow | null>(null);

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Reviews' }, { label: 'Customer Feedback' }]} title="Customer Feedback"
        description="Every rating and comment customers left after a service." />
      <Card>
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search comment, customer, mechanic or request ID" className="sm:w-80" />
          <Select value={values.rating} onChange={(e) => set({ rating: e.target.value })} aria-label="Rating" className="sm:w-40">
            <option value="">Any rating</option>
            <option value="low">1–2 stars</option>
            {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{r} star{r > 1 ? 's' : ''}</option>)}
          </Select>
          <Select value={values.flagged} onChange={(e) => set({ flagged: e.target.value })} aria-label="Moderation" className="sm:w-40">
            <option value="">All reviews</option>
            <option value="1">Flagged</option>
            <option value="0">Not flagged</option>
          </Select>
          <Select value={values.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="sm:w-40">
            <option value="">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="lowest">Lowest rating</option>
            <option value="highest">Highest rating</option>
          </Select>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-slate-900" checked={values.withComment === '1'}
              onChange={(e) => set({ withComment: e.target.checked ? '1' : '' })} />
            With comments only
          </label>
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>

        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={3} />
          : data.items.length === 0 ? (
            <EmptyState icon={<MessageSquareText className="size-5" />} title={active ? 'No reviews match these filters' : 'No reviews yet'}
              action={active ? <Button size="sm" onClick={clear}>Clear filters</Button> : undefined} />
          ) : (
            <>
              <ul className={cx('divide-y divide-slate-100 border-t border-slate-200 transition-opacity', loading && 'opacity-60')}>
                {data.items.map((r) => (
                  <li key={r.id} className={cx('px-5 py-4', r.flagged && 'bg-slate-50/80')}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Stars value={r.rating} />
                          <span className="text-sm font-medium text-slate-900">{r.rating}/5</span>
                          {r.flagged && <Badge tone="red" icon={<Flag className="size-3" />}>Flagged</Badge>}
                          {r.is_demo ? <Badge tone="amber">Demo</Badge> : null}
                        </div>
                        <p className={cx('mt-2 text-sm', r.comment ? 'text-slate-800' : 'italic text-slate-400', r.flagged && 'text-slate-500')}>
                          {r.comment ? `“${r.comment}”` : 'No comment, rating only'}
                        </p>
                        <p className="mt-2 flex flex-wrap gap-x-2 text-xs text-slate-500">
                          <span>{r.customer_name ?? 'Customer'}</span>
                          <span aria-hidden>·</span>
                          <span>for {can('mechanics.view') ? <Link to={`/mechanics/${r.mechanic_id}`} className="font-medium text-slate-700 hover:text-accent-600">{r.mechanic_name}</Link> : r.mechanic_name}</span>
                          {r.category && <><span aria-hidden>·</span><span>{r.category}</span></>}
                          {r.request_id && <><span aria-hidden>·</span>{can('requests.view') ? <Link to={`/requests/${r.request_id}`} className="tabular hover:text-accent-600">{r.request_id}</Link> : <span className="tabular">{r.request_id}</span>}</>}
                          <span aria-hidden>·</span>
                          <time dateTime={r.created_at} title={fmtDateTime(r.created_at)}>{fmtRelative(r.created_at)}</time>
                        </p>
                        {r.flagged && r.flag_reason && (
                          <p className="mt-2 text-xs text-slate-600">
                            <span className="font-medium">Flag reason:</span> {r.flag_reason}
                            {r.flagged_by_name && <span className="text-slate-400"> · {r.flagged_by_name}, {fmtRelative(r.flagged_at)}</span>}
                          </p>
                        )}
                      </div>
                      {moderate && (
                        <Button size="sm" variant={r.flagged ? 'secondary' : 'danger-soft'} className="self-start"
                          icon={r.flagged ? <FlagOff className="size-3.5" /> : <Flag className="size-3.5" />} onClick={() => setTarget(r)}>
                          {r.flagged ? 'Unflag' : 'Flag'}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
      <p className="mt-3 text-xs text-slate-400">Flagging hides a review from rating averages here. Reviews are never deleted, and the customer app is not changed.</p>

      <ConfirmDialog open={!!target} onClose={() => setTarget(null)}
        title={target?.flagged ? 'Unflag this review?' : 'Flag this review?'}
        tone={target?.flagged ? 'primary' : 'danger'}
        confirmLabel={target?.flagged ? 'Unflag review' : 'Flag review'}
        description={target?.flagged
          ? 'The review will count towards the mechanic\'s rating again.'
          : 'Flagged reviews are excluded from the mechanic\'s average and from quality reports. Use this for abusive, fake or off-topic reviews, not for negative but genuine feedback.'}
        reason={{ label: 'Reason', required: true, minLength: 5, placeholder: target?.flagged ? 'e.g. Verified with the customer: review is genuine' : 'e.g. Contains abusive language' }}
        onConfirm={async (reason) => {
          const t = target!;
          await api(`/reviews/${t.id}/flag`, { method: 'POST', body: { flagged: !t.flagged, reason } });
          toast.success(t.flagged ? 'Review unflagged' : 'Review flagged', `Review for ${t.mechanic_name}`);
          reload();
        }} />
    </>
  );
}
