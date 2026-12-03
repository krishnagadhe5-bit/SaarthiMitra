import { BookOpen, Plus } from 'lucide-react';
import { qs } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { fmtRelative } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, ButtonLink, Card, Select } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { KbStatusBadge, SafetyBadge, type KbMeta, type KbStatus } from './shared';

interface Row {
  id: number; category: string; language: string; safety_critical: boolean; status: KbStatus; version: number; published_version: number | null;
  published_at: string | null; updated_at: string; is_demo: number; title: string; excerpt: string; last_edited_by_name: string | null;
}
interface List { items: Row[]; total: number; page: number; pageSize: number; editor: boolean; counts: Partial<Record<KbStatus, number>> | null }

type Tab = 'all' | KbStatus;

export default function KnowledgeBasePage() {
  const { can } = useAuth();
  const { values, page, set, clear, active } = useFilters(['q', 'status', 'category', 'language', 'safety'] as const);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const meta = useApi<KbMeta>('/kb/meta');
  const { data, error, loading, reload } = useApi<List>(`/kb${qs({ ...values, page, pageSize: 20 })}`);
  const editor = data?.editor;
  const filtersActive = active && !(values.status && !values.q && !values.category && !values.language && !values.safety);

  const columns: Column<Row>[] = [
    { key: 'title', header: 'Article', cell: (a) => (
      <div className="max-w-xl">
        <p className="font-medium text-slate-900">{a.title}</p>
        <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{a.excerpt}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {a.safety_critical && <SafetyBadge />}
          {a.is_demo ? <Badge tone="amber">Demo</Badge> : null}
        </div>
      </div>
    ) },
    { key: 'cat', header: 'Category', hideBelow: 'md', cell: (a) => <span className="text-xs text-slate-600">{meta.data?.categories[a.category] ?? a.category}</span> },
    { key: 'lang', header: 'Language', hideBelow: 'lg', cell: (a) => <span className="text-xs text-slate-600">{meta.data?.languages[a.language] ?? a.language}</span> },
    ...(editor ? [
      { key: 'status', header: 'Status', cell: (a: Row) => (
        <div className="space-y-1">
          <KbStatusBadge status={a.status} />
          {a.published_version != null && a.status !== 'published' && a.status !== 'archived' && <p className="text-[11px] text-slate-500">v{a.published_version} is live</p>}
        </div>
      ) },
      { key: 'edited', header: 'Last edit', hideBelow: 'md', cell: (a: Row) => <div className="text-xs"><p className="text-slate-700">{a.last_edited_by_name ?? '—'}</p><p className="text-slate-400">{fmtRelative(a.updated_at)} · v{a.version}</p></div> },
    ] as Column<Row>[] : [
      { key: 'pub', header: 'Published', hideBelow: 'md', cell: (a: Row) => <span className="text-xs text-slate-500">{fmtRelative(a.published_at)}</span> },
    ] as Column<Row>[]),
  ];

  const c = data?.counts;
  const total = c ? Object.values(c).reduce((s, n) => s + (n ?? 0), 0) : undefined;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'AI Management' }, { label: 'Knowledge base' }]} title="Knowledge base"
        description={editor
          ? 'Articles go live only after review. Safety-critical articles must be approved by someone other than the person who wrote or submitted them.'
          : 'Published guidance for customers and support staff.'}
        actions={can('kb.edit') && <ButtonLink to="/ai/knowledge-base/new" variant="primary" icon={<Plus className="size-4" />}>New article</ButtonLink>} />
      <Card>
        {editor && (
          <Tabs<Tab> label="Article status" value={(values.status || 'all') as Tab} onChange={(v) => set({ status: v === 'all' ? '' : v })}
            tabs={[
              { value: 'all', label: 'All', count: total },
              { value: 'in_review', label: 'In review', count: c?.in_review ?? 0 },
              { value: 'draft', label: 'Drafts', count: c?.draft ?? 0 },
              { value: 'published', label: 'Published', count: c?.published ?? 0 },
              { value: 'archived', label: 'Archived', count: c?.archived ?? 0 },
            ]} />
        )}
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search title and content" className="sm:w-72" />
          <Select value={values.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category" className="sm:w-48">
            <option value="">All categories</option>
            {meta.data && Object.entries(meta.data.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={values.language} onChange={(e) => set({ language: e.target.value })} aria-label="Language" className="sm:w-36">
            <option value="">All languages</option>
            {meta.data && Object.entries(meta.data.languages).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300" checked={values.safety === '1'} onChange={(e) => set({ safety: e.target.checked ? '1' : '' })} />
            Safety-critical only
          </label>
          {filtersActive && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton cols={4} />
          : data.items.length === 0 ? (
            <EmptyState icon={<BookOpen className="size-5" />} title={active ? 'No articles match' : 'No articles yet'}
              description={!active && can('kb.edit') ? 'Write the first article. It will stay a draft until it is reviewed.' : undefined}
              action={!active && can('kb.edit') ? <ButtonLink to="/ai/knowledge-base/new" size="sm" variant="primary">New article</ButtonLink> : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(a) => a.id} rowHref={(a) => `/ai/knowledge-base/${a.id}`} dim={loading} caption="Knowledge base articles" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
    </>
  );
}
