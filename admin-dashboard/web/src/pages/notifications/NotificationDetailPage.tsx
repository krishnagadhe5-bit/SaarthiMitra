import { useParams } from 'react-router-dom';
import { Info, Users, Wrench } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime, fmtNumber } from '../../lib/format';
import type { NotificationKind } from '../../lib/types';
import { Badge, Card, CardHeader, DescriptionList } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState, PageLoading } from '../../components/ui/States';
import { KIND_BADGE } from './HistoryPage';

interface Detail {
  notification: { id: number; kind: NotificationKind; title: string; body: string; audience_label: string; recipient_count: number; created_at: string; sender_name: string | null };
  statusCounts: { status: string; n: number }[];
  recipients: { recipient_type: 'user' | 'mechanic'; recipient_id: number; status: string; name: string | null; city: string | null }[];
  providerConfigured: boolean;
}

const STATUS: Record<string, [ 'amber' | 'green' | 'red' | 'blue', string]> = {
  awaiting_provider: ['amber', 'Awaiting provider'], sent: ['blue', 'Sent'], delivered: ['green', 'Delivered'], failed: ['red', 'Failed'],
};

export default function NotificationDetailPage() {
  const { id } = useParams();
  const { data, error, reload } = useApi<Detail>(`/notifications/${id}`);
  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const n = data.notification;
  const allAwaiting = data.statusCounts.length === 1 && data.statusCounts[0]!.status === 'awaiting_provider';

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Communication' }, { label: 'Notification History', to: '/notifications/history' }, { label: `#${n.id}` }]}
        title={n.title} actions={<Badge tone={KIND_BADGE[n.kind][0]}>{KIND_BADGE[n.kind][1]}</Badge>} />

      {allAwaiting && (
        <div className="mb-6 flex gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {data.providerConfigured
            ? <p>This notification is in the recipients' in-app lists. <span className="font-semibold">The push notification has not been sent yet.</span></p>
            : <p>This notification was saved before in-app delivery existed and <span className="font-semibold">has not been delivered to anyone</span>. No push or SMS provider is connected.</p>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Message" />
            <p className="whitespace-pre-wrap px-5 pb-5 text-sm text-slate-800">{n.body}</p>
          </Card>
          <Card>
            <CardHeader title="Recipients" description={data.recipients.length < n.recipient_count ? `First ${data.recipients.length} of ${fmtNumber(n.recipient_count)}` : undefined} />
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {data.recipients.map((r) => (
                <li key={`${r.recipient_type}-${r.recipient_id}`} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                  {r.recipient_type === 'user' ? <Users className="size-4 text-slate-400" aria-label="Customer" /> : <Wrench className="size-4 text-slate-400" aria-label="Mechanic" />}
                  <span className="flex-1 text-slate-800">{r.name ?? `#${r.recipient_id}`}</span>
                  <span className="hidden text-xs text-slate-400 sm:inline">{r.city}</span>
                  <Badge tone={STATUS[r.status]?.[0] ?? 'neutral'}>{STATUS[r.status]?.[1] ?? r.status}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader title="Details" />
          <DescriptionList className="px-5 pb-5" items={[
            { label: 'Audience', value: n.audience_label },
            { label: 'Recipients', value: <span className="tabular">{fmtNumber(n.recipient_count)}</span> },
            ...data.statusCounts.map((s) => ({ label: STATUS[s.status]?.[1] ?? s.status, value: <span className="tabular">{fmtNumber(s.n)}</span> })),
            { label: 'Created', value: fmtDateTime(n.created_at) },
            { label: 'Created by', value: n.sender_name },
          ]} />
        </Card>
      </div>
    </>
  );
}
