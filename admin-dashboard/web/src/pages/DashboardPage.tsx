import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowRight, CheckCircle2, ClipboardList, Clock, ShieldCheck, UserPlus, Users, UserCheck, Wrench, XCircle,
  ShieldQuestion, CircleUserRound, IdCard,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { Card, CardHeader, ButtonLink, Skeleton, cx } from '../components/ui/primitives';
import { PageHeader } from '../components/ui/Layout';
import { ErrorState, EmptyState } from '../components/ui/States';
import { RequestStatusBadge, VerificationBadge, PriorityBadge } from '../components/ui/StatusBadge';
import { AreaTrend, ChartCard, Columns, HBars, Legend, C } from '../components/charts/Charts';
import {
  fmtDay, fmtMonth, fmtMonthYear, fmtNumber, fmtRelative, REQUEST_STATUS_LABEL, VERIFICATION_LABEL,
} from '../lib/format';
import type { Priority, RequestStatus, VerificationStatus } from '../lib/types';

interface Summary {
  stats: Record<'totalUsers' | 'activeUsers' | 'totalMechanics' | 'verifiedMechanics' | 'pendingVerification' | 'pendingProfileChanges' | 'waitingRequests'
    | 'totalRequests' | 'activeRequests' | 'completedRequests' | 'cancelledRequests', number>;
  recentRequests?: { id: string; status: RequestStatus; priority: Priority; created_at: string; city: string; category: string; customer_name: string; mechanic_name: string | null }[];
  pendingDriverVerification?: number;
  unrecordedPayments?: { overdue: number; alertDays: number };
  pendingApprovals?: { id: number; name: string; business_name: string | null; city: string; verification_status: VerificationStatus; applied_at: string }[];
  recentActivity: { kind: 'request' | 'mechanic' | 'user'; ref: string; detail: string; actor: string | null; created_at: string }[];
}
interface Analytics {
  userGrowth: { month: string; newUsers: number; totalUsers: number }[];
  requestsDaily: { date: string; requests: number }[];
  outcomesMonthly: { month: string; completed: number; cancelled: number }[];
  mechanicRegistrations: { month: string; registrations: number }[];
  categories: { id: string; name: string; requests: number }[];
  categoriesWindowDays: number;
}

function Stat({ label, value, hint, icon, to }: { label: string; value?: number; hint?: string; icon: ReactNode; to?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span className="text-slate-400" aria-hidden>{icon}</span>
      </div>
      {value === undefined ? <Skeleton className="mt-3 h-7 w-20" /> : (
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular">{fmtNumber(value)}</p>
      )}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = 'block rounded-xl bg-white p-4 ring-1 ring-slate-200/80 shadow-xs';
  return to ? <Link to={to} className={cx(cls, 'transition-shadow hover:shadow-md hover:ring-slate-300')}>{body}</Link> : <div className={cls}>{body}</div>;
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function activityText(a: Summary['recentActivity'][number]): { icon: ReactNode; text: ReactNode; to?: string } {
  if (a.kind === 'request') {
    const by = a.actor === 'staff' ? ' by staff' : a.actor === 'customer' ? ' by customer' : a.actor === 'mechanic' ? ' by mechanic' : '';
    return {
      icon: <ClipboardList className="size-3.5" />,
      text: <><span className="font-medium text-slate-900">{a.ref}</span> {a.detail === 'pending' ? 'raised' : <>→ {REQUEST_STATUS_LABEL[a.detail]}</>}{by}</>,
      to: `/requests/${a.ref}`,
    };
  }
  if (a.kind === 'mechanic') {
    return {
      icon: <Wrench className="size-3.5" />,
      text: <><span className="font-medium text-slate-900">{a.actor}</span> {a.detail === 'pending' ? 'applied as a mechanic' : <>marked {VERIFICATION_LABEL[a.detail]}</>}</>,
      to: `/mechanics/${a.ref}`,
    };
  }
  return { icon: <UserPlus className="size-3.5" />, text: <><span className="font-medium text-slate-900">{a.actor}</span> registered</>, to: `/users/${a.ref}` };
}

export default function DashboardPage() {
  const { staff, can } = useAuth();
  const summary = useApi<Summary>('/dashboard/summary');
  const analytics = useApi<Analytics>('/dashboard/analytics');
  const s = summary.data?.stats;
  const a = analytics.data;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader
        title={`${greet}, ${staff?.name.split(' ')[0] ?? ''}`}
        description="Platform overview. Figures update each time you load this page."
        actions={<>
          {can('mechanics.verify') && (
            <ButtonLink to="/mechanics/verification" icon={<ShieldCheck className="size-4" />}>
              Review applications{s ? ` (${s.pendingVerification})` : ''}
            </ButtonLink>
          )}
          {can('drivers.verify') && summary.data?.pendingDriverVerification !== undefined && (
            <ButtonLink to="/drivers/verification" icon={<IdCard className="size-4" />}>
              Driver documents ({summary.data.pendingDriverVerification})
            </ButtonLink>
          )}
          {can('requests.view') && (
            <ButtonLink to="/requests/active?unassigned=1" icon={<UserCheck className="size-4" />}>Unassigned requests</ButtonLink>
          )}
          {can('requests.view') && (
            <ButtonLink to="/requests/active" variant="primary" icon={<Activity className="size-4" />}>Active requests</ButtonLink>
          )}
        </>}
      />

      {summary.error ? <Card><ErrorState error={summary.error} onRetry={summary.reload} /></Card> : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Registered users" value={s?.totalUsers} icon={<Users className="size-4" />} to={can('users.view') ? '/users' : undefined} />
            <Stat label="Active users" value={s?.activeUsers} hint="Active in the last 30 days" icon={<CircleUserRound className="size-4" />} to={can('users.view') ? '/users?status=active' : undefined} />
            <Stat label="Total mechanics" value={s?.totalMechanics} icon={<Wrench className="size-4" />} to={can('mechanics.view') ? '/mechanics' : undefined} />
            <Stat label="Verified mechanics" value={s?.verifiedMechanics} hint={s ? `${pct(s.verifiedMechanics, s.totalMechanics)} of all mechanics` : undefined} icon={<ShieldCheck className="size-4" />} to={can('mechanics.view') ? '/mechanics?verification=verified' : undefined} />
            <Stat label="Profile changes to review" value={s?.pendingProfileChanges} hint="Name, garage, city or ID changed by mechanics" icon={<ShieldQuestion className="size-4" />} to={can('mechanics.view') ? '/mechanics?profileChange=1' : undefined} />
            <Stat label="Pending verification" value={s?.pendingVerification} hint="Pending or under review" icon={<ShieldQuestion className="size-4" />} to={can('mechanics.view') ? '/mechanics/verification' : undefined} />
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="Assistance requests" value={s?.totalRequests} hint="All time" icon={<ClipboardList className="size-4" />} to={can('requests.view') ? '/requests' : undefined} />
            <Stat label="Active requests" value={s?.activeRequests} hint="Pending through in progress" icon={<Activity className="size-4" />} to={can('requests.view') ? '/requests/active' : undefined} />
            <Stat label="Waiting too long" value={s?.waitingRequests} hint="No mechanic after a couple of hours" icon={<Activity className="size-4" />} to={can('requests.view') ? '/requests/active?waiting=1' : undefined} />
            <Stat label="Completed" value={s?.completedRequests} hint={s ? `${pct(s.completedRequests, s.totalRequests)} completion rate` : undefined} icon={<CheckCircle2 className="size-4" />} to={can('requests.view') ? '/requests/completed' : undefined} />
            {summary.data?.unrecordedPayments && <Stat label="Payments not recorded" value={summary.data.unrecordedPayments.overdue} hint={`Completed ${summary.data.unrecordedPayments.alertDays}+ days ago`} icon={<Activity className="size-4" />} to={can('finance.manage') ? '/finance/transactions' : undefined} />}
            <Stat label="Cancelled" value={s?.cancelledRequests} hint={s ? `${pct(s.cancelledRequests, s.totalRequests)} of all requests` : undefined} icon={<XCircle className="size-4" />} to={can('requests.view') ? '/requests/cancelled' : undefined} />
          </div>
        </div>
      )}

      {analytics.error ? <Card className="mt-6"><ErrorState error={analytics.error} onRetry={analytics.reload} /></Card> : !a ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 lg:col-span-2" /><Skeleton className="h-80" /></div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <ChartCard className="lg:col-span-2" title="User growth" description="Total registered users at month end, last 12 months"
              table={{ columns: ['Month', 'New users', 'Total users'], rows: a.userGrowth.map((r) => [fmtMonthYear(r.month), r.newUsers, r.totalUsers]) }}>
              <AreaTrend data={a.userGrowth} x="month" y="totalUsers" name="Total users" xFormat={fmtMonth}
                extra={(row) => <p className="mt-1 text-slate-500">+{fmtNumber(Number(row.newUsers))} new this month</p>} />
            </ChartCard>
            <ChartCard title="Popular assistance categories" description={`Requests by category, last ${a.categoriesWindowDays} days`}
              empty={a.categories.every((c) => c.requests === 0)}
              table={{ columns: ['Category', 'Requests'], rows: a.categories.map((c) => [c.name, c.requests]) }}>
              <HBars data={a.categories} label="name" value="requests" name="Requests" />
            </ChartCard>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <ChartCard className="lg:col-span-2" title="Assistance requests" description="Requests raised per day, last 30 days"
              table={{ columns: ['Date', 'Requests'], rows: a.requestsDaily.map((r) => [fmtDay(r.date), r.requests]) }}>
              <Columns data={a.requestsDaily} x="date" xFormat={fmtDay} series={[{ key: 'requests', name: 'Requests', color: C.s1 }]} maxBarSize={16} />
            </ChartCard>
            <ChartCard title="Completed vs cancelled" description="By month raised, last 6 months"
              legend={<Legend items={[{ label: 'Completed', color: C.s1 }, { label: 'Cancelled', color: C.s2 }]} />}
              table={{ columns: ['Month', 'Completed', 'Cancelled'], rows: a.outcomesMonthly.map((r) => [fmtMonthYear(r.month), r.completed, r.cancelled]) }}>
              <Columns data={a.outcomesMonthly} x="month" xFormat={fmtMonth} height={220}
                series={[{ key: 'completed', name: 'Completed', color: C.s1 }, { key: 'cancelled', name: 'Cancelled', color: C.s2 }]} />
            </ChartCard>
          </div>
        </>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {a ? (
          <ChartCard title="Mechanic registrations" description="New mechanic applications per month"
            table={{ columns: ['Month', 'Applications'], rows: a.mechanicRegistrations.map((r) => [fmtMonthYear(r.month), r.registrations]) }}>
            <Columns data={a.mechanicRegistrations} x="month" xFormat={fmtMonth} series={[{ key: 'registrations', name: 'Applications', color: C.s1 }]} />
          </ChartCard>
        ) : !analytics.error && <Skeleton className="h-80" />}

        {(can('requests.view') || can('mechanics.view') || can('users.view')) && <Card className="flex flex-col">
          <CardHeader title="Recent activity" description="Latest platform events you have access to" />
          <div className="flex-1 px-5 pb-4">
            {!summary.data ? <div className="space-y-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-5" />)}</div>
              : summary.data.recentActivity.length === 0 ? <EmptyState title="No activity yet" />
              : (
                <ol className="space-y-3">
                  {summary.data.recentActivity.slice(0, 8).map((ev, i) => {
                    const t = activityText(ev);
                    const inner = (
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">{t.icon}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] text-slate-600">{t.text}</p>
                          <p className="text-[11px] text-slate-400">{fmtRelative(ev.created_at)}</p>
                        </div>
                      </div>
                    );
                    return <li key={i}>{t.to ? <Link to={t.to} className="block rounded-md hover:bg-slate-50">{inner}</Link> : inner}</li>;
                  })}
                </ol>
              )}
          </div>
        </Card>}

        {summary.data?.pendingApprovals && (
          <Card className="flex flex-col">
            <CardHeader title="Pending approvals" description="Oldest mechanic applications first"
              actions={<Link to="/mechanics/verification" className="text-xs font-medium text-accent-600 hover:text-accent-700">View all</Link>} />
            <div className="flex-1 pb-2">
              {summary.data.pendingApprovals.length === 0
                ? <EmptyState icon={<ShieldCheck className="size-5" />} title="All caught up" description="No mechanic applications are waiting." />
                : (
                  <ul className="divide-y divide-slate-100">
                    {summary.data.pendingApprovals.map((m) => (
                      <li key={m.id}>
                        <Link to={`/mechanics/${m.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-slate-50">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-slate-900">{m.name}</p>
                            <p className="truncate text-xs text-slate-500">{m.business_name ?? 'Independent'} · {m.city}</p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <VerificationBadge status={m.verification_status} />
                            <span className="flex items-center gap-1 text-[11px] text-slate-400"><Clock className="size-3" />{fmtRelative(m.applied_at)}</span>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
            </div>
          </Card>
        )}
      </div>

      {summary.data?.recentRequests && (
        <Card className="mt-4">
          <CardHeader title="Recent assistance requests" actions={<ButtonLink to="/requests" size="sm" icon={<ArrowRight className="size-3.5" />}>All requests</ButtonLink>} />
          {summary.data.recentRequests.length === 0 ? <EmptyState title="No requests yet" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-y border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="py-2.5 pl-5 pr-4 font-medium">Request</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">Category</th>
                  <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Mechanic</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="hidden py-2.5 pl-4 pr-5 font-medium sm:table-cell">Raised</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.data.recentRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 pl-5 pr-4"><Link to={`/requests/${r.id}`} className="font-mono text-xs font-medium text-slate-900 hover:text-accent-600">{r.id}</Link>
                        {r.priority !== 'normal' && <span className="ml-2"><PriorityBadge priority={r.priority} /></span>}</td>
                      <td className="px-4 py-3"><p className="text-slate-900">{r.customer_name}</p><p className="text-xs text-slate-500">{r.city}</p></td>
                      <td className="hidden px-4 py-3 text-slate-600 md:table-cell">{r.category}</td>
                      <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">{r.mechanic_name ?? <span className="text-slate-400">Unassigned</span>}</td>
                      <td className="px-4 py-3"><RequestStatusBadge status={r.status} /></td>
                      <td className="hidden py-3 pl-4 pr-5 text-xs text-slate-500 sm:table-cell">{fmtRelative(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
