import { Link } from 'react-router-dom';
import { Bot, FlaskConical, PlugZap, Radio } from 'lucide-react';
import { qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useFilters } from '../../hooks/useFilters';
import { fmtDateTime, fmtDay, fmtNumber, fmtRelative } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Card, CardHeader, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { StatTile } from '../../components/ui/StatTile';
import { DateRange } from '../../components/ui/DateRange';
import { AreaTrend, ChartCard, HBars } from '../../components/charts/Charts';

type Outcome = 'answered' | 'unresolved' | 'escalated' | 'failed';
interface Analytics {
  range: { from: string; to: string };
  totals: { conversations: number; users: number; answered: number; unresolved: number; escalated: number; failed: number; avg_messages: number | null; demo: number };
  daily: { day: string; conversations: number; not_resolved: number }[];
  languages: { language: string; n: number; label: string }[];
  topics: { topic: string; n: number; not_resolved: number; escalated: number }[];
  questions: { question: string; n: number; not_resolved: number }[];
  source: { liveConnected: boolean; lastReceivedAt: string | null; activeKeys: number };
}
interface Conv { id: string; language: string; channel: string; topic: string | null; first_question: string | null; message_count: number; outcome: Outcome; started_at: string; is_demo: number }

const OUTCOME: Record<Outcome, { label: string; tone: 'green' | 'amber' | 'blue' | 'red' }> = {
  answered: { label: 'Answered', tone: 'green' }, unresolved: { label: 'Unresolved', tone: 'amber' },
  escalated: { label: 'Handed to staff', tone: 'blue' }, failed: { label: 'Failed', tone: 'red' },
};
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');

function SourceBanner({ a }: { a: Analytics }) {
  const { can } = useAuth();
  const { source, totals } = a;
  if (source.liveConnected) {
    return (
      <div className="mb-6 flex gap-3 rounded-xl bg-emerald-50 p-3.5 text-sm text-emerald-900 ring-1 ring-emerald-200" role="note">
        <Radio className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p><span className="font-semibold">Receiving data from the AI assistant.</span> Last batch {fmtRelative(source.lastReceivedAt)}.
          {totals.demo > 0 && ` ${fmtNumber(totals.demo)} demo conversations in this period are also included and marked Demo.`}</p>
      </div>
    );
  }
  return (
    <div className="mb-6 space-y-3">
      {totals.demo > 0 && (
        <div className="flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
          <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">Demo data.</span> Every conversation shown here is sample data generated for this dashboard. It does not describe real customers.</p>
        </div>
      )}
      <div className="flex gap-3 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700 ring-1 ring-slate-200" role="note">
        <PlugZap className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p><span className="font-semibold">No AI assistant is connected yet.</span> The driver app has an assistant, but it doesn't send its conversation summaries to this dashboard yet. Once it does, they can arrive here with an integration key
          {source.activeKeys > 0 ? ` (${source.activeKeys} active key${source.activeKeys > 1 ? 's' : ''} created, nothing received yet).` : '.'}{' '}
          {can('settings.manage') && <Link to="/settings#integrations" className="font-medium underline">Set up the integration</Link>}</p>
      </div>
    </div>
  );
}

export default function AIAnalyticsPage() {
  const { values, page, set } = useFilters(['from', 'to', 'outcome', 'topic'] as const);
  const range = { from: values.from, to: values.to };
  const { data, error, reload } = useApi<Analytics>(`/ai/analytics${qs(range)}`);
  const convs = useApi<{ items: Conv[]; total: number; page: number; pageSize: number }>(`/ai/conversations${qs({ ...range, outcome: values.outcome, topic: values.topic, page, pageSize: 15 })}`);
  const t = data?.totals;

  const columns: Column<Conv>[] = [
    { key: 'q', header: 'First question', cell: (c) => <div className="max-w-md"><p className="text-slate-900">{c.first_question ?? <span className="text-slate-400">Not provided</span>}</p><p className="text-xs text-slate-500">{c.topic ?? 'Uncategorised'}</p></div> },
    { key: 'outcome', header: 'Outcome', cell: (c) => <span className="flex gap-1.5"><Badge tone={OUTCOME[c.outcome].tone}>{OUTCOME[c.outcome].label}</Badge>{c.is_demo ? <Badge tone="amber">Demo</Badge> : null}</span> },
    { key: 'msgs', header: 'Messages', className: 'text-right', hideBelow: 'md', cell: (c) => <span className="tabular">{c.message_count}</span> },
    { key: 'lang', header: 'Language', hideBelow: 'lg', cell: (c) => <span className="text-xs uppercase text-slate-600">{c.language} · {c.channel}</span> },
    { key: 'at', header: 'Started', hideBelow: 'sm', cell: (c) => <span className="text-xs text-slate-500">{fmtDateTime(c.started_at)}</span> },
  ];

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'AI Management' }, { label: 'AI analytics' }]} title="AI assistant analytics"
        description="How customers use the in-app assistant and where it falls short."
        actions={<DateRange from={values.from} to={values.to} defaultDays={30} onChange={(v) => set(v)} />} />
      {error ? <Card><ErrorState error={error} onRetry={reload} /></Card> : (
        <>
          {data && <SourceBanner a={data} />}
          {data && t!.conversations === 0 ? (
            <Card><EmptyState icon={<Bot className="size-5" />} title="No conversations in this period" description="Try a longer date range." /></Card>
          ) : (
            <>
              <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatTile label="Conversations" value={t && fmtNumber(t.conversations)} hint={t && `${fmtNumber(t.users)} identified customers`} />
                <StatTile label="Answered by assistant" value={t && pct(t.answered, t.conversations)} hint={t && `${fmtNumber(t.answered)} conversations`} />
                <StatTile label="Handed to staff" value={t && pct(t.escalated, t.conversations)} hint={t && `${fmtNumber(t.escalated)} escalations`} />
                <StatTile label="Unresolved or failed" value={t && pct(t.unresolved + t.failed, t.conversations)} tone={t && (t.unresolved + t.failed) / (t.conversations || 1) > 0.2 ? 'warn' : undefined}
                  hint={t && `Avg ${t.avg_messages ?? '—'} messages per conversation`} />
              </div>
              <div className="mb-6 grid gap-6 lg:grid-cols-3">
                <ChartCard className="lg:col-span-2" title="Conversations per day" empty={!data}
                  table={{ columns: ['Day', 'Conversations', 'Not resolved'], rows: (data?.daily ?? []).map((d) => [fmtDay(d.day), d.conversations, d.not_resolved]) }}>
                  <AreaTrend data={data?.daily ?? []} x="day" y="conversations" name="Conversations" xFormat={fmtDay}
                    extra={(r) => <p className="mt-1 flex justify-between gap-4 text-slate-500"><span>Not resolved</span><span className="tabular">{fmtNumber(Number(r.not_resolved))}</span></p>} />
                </ChartCard>
                <ChartCard title="Languages" table={{ columns: ['Language', 'Conversations'], rows: (data?.languages ?? []).map((l) => [l.label, l.n]) }}>
                  <HBars data={data?.languages ?? []} label="label" value="n" name="Conversations" />
                </ChartCard>
              </div>
              <div className="mb-6 grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader title="Topics" description="Click a topic to list its unresolved conversations" />
                  <div className="overflow-x-auto px-5 pb-4">
                    <table className="w-full text-sm tabular">
                      <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 font-medium">Topic</th><th className="py-2 text-right font-medium">Count</th><th className="py-2 text-right font-medium">Unresolved</th><th className="hidden py-2 text-right font-medium sm:table-cell">Escalated</th></tr></thead>
                      <tbody>{(data?.topics ?? []).map((r) => {
                        const bad = r.n ? r.not_resolved / r.n : 0;
                        return (
                          <tr key={r.topic} className="border-t border-slate-100">
                            <td className="py-2"><button type="button" className="text-left text-accent-600 hover:underline" onClick={() => set({ topic: r.topic, outcome: '' })}>{r.topic}</button></td>
                            <td className="py-2 text-right">{fmtNumber(r.n)}</td>
                            <td className={`py-2 text-right ${bad > 0.25 ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{pct(r.not_resolved, r.n)}</td>
                            <td className="hidden py-2 text-right text-slate-600 sm:table-cell">{pct(r.escalated, r.n)}</td>
                          </tr>
                        );
                      })}</tbody>
                    </table>
                  </div>
                </Card>
                <Card>
                  <CardHeader title="Most asked questions" description="Grouped by exact wording of the first message" />
                  <ol className="space-y-2 px-5 pb-5">
                    {(data?.questions ?? []).map((q, i) => (
                      <li key={q.question} className="flex items-start gap-3 text-sm">
                        <span className="w-5 shrink-0 text-right text-xs text-slate-400 tabular">{i + 1}</span>
                        <span className="min-w-0 flex-1 text-slate-800">{q.question}</span>
                        <span className="shrink-0 tabular text-slate-600">{fmtNumber(q.n)}</span>
                        <span className="w-24 shrink-0 text-right text-xs text-slate-500">{pct(q.not_resolved, q.n)} unresolved</span>
                      </li>
                    ))}
                  </ol>
                </Card>
              </div>
              <Card>
                <CardHeader title="Conversations needing attention" description="Candidates for new knowledge-base articles. Customer identities are not shown here." />
                <FilterBar>
                  <Select value={values.outcome} onChange={(e) => set({ outcome: e.target.value })} aria-label="Outcome" className="sm:w-48">
                    <option value="">Not answered (all)</option><option value="unresolved">Unresolved</option><option value="escalated">Handed to staff</option><option value="failed">Failed</option><option value="answered">Answered</option>
                  </Select>
                  {values.topic && <Badge tone="blue">Topic: {values.topic} <button type="button" className="ml-1 font-semibold" aria-label="Clear topic" onClick={() => set({ topic: '' })}>×</button></Badge>}
                </FilterBar>
                {convs.error ? <ErrorState error={convs.error} onRetry={convs.reload} />
                  : !convs.data ? <TableSkeleton cols={4} rows={5} />
                  : convs.data.items.length === 0 ? <EmptyState title="Nothing here" description="No conversations match in this period." />
                  : (
                    <>
                      <DataTable columns={columns} rows={convs.data.items} rowKey={(c) => c.id} dim={convs.loading} caption="Conversations" />
                      <Pagination page={convs.data.page} pageSize={convs.data.pageSize} total={convs.data.total} onPage={(p) => set({ page: String(p) })} />
                    </>
                  )}
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
