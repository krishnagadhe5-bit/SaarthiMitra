import { useEffect, useId, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, Check, Info, Pencil, RotateCcw, Send, ShieldAlert, Undo2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useMutation } from '../../hooks/useApi';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, Card, CardHeader, Field, Input, Select, Textarea, cx } from '../../components/ui/primitives';
import { PageHeader, Tabs } from '../../components/ui/Layout';
import { ErrorState, PageLoading } from '../../components/ui/States';
import { ConfirmDialog } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { KbStatusBadge, SafetyBadge, type KbMeta, type KbStatus } from './shared';

interface Live { title: string; body: string; version: number; published_at: string; published_by_name: string | null }
interface Revision { id: number; version: number; event: string; note: string | null; created_at: string; title: string; staff_name: string | null }
interface Allowed { edit: boolean; submit: boolean; approve: boolean; approveBlockedReason: string | null; reject: boolean; archive: boolean; restore: boolean }
interface EditorView {
  editor: true;
  article: {
    id: number; category: string; language: string; safety_critical: boolean; title: string; body: string; status: KbStatus; version: number;
    review_note: string | null; submitted_at: string | null; updated_at: string; created_at: string; is_demo: number;
    last_edited_by_name: string | null; submitted_by_name: string | null; created_by_name: string | null;
  };
  live: Live | null; revisions: Revision[]; hasUnpublishedChanges: boolean; allowed: Allowed;
}
interface ReaderView { editor: false; article: { id: number; category: string; language: string; safety_critical: boolean; is_demo: number }; live: Live }

const EVENT_LABEL: Record<string, string> = {
  created: 'created the article', edited: 'edited', submitted: 'submitted for review', approved: 'approved and published',
  rejected: 'sent back for changes', archived: 'archived', restored: 'restored as a draft',
};

function ArticleBody({ title, body }: { title: string; body: string }) {
  return (
    <article className="px-5 pb-6">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{body}</div>
    </article>
  );
}

function ArticleForm({ meta, initial, submitLabel, onSubmit, onCancel, canUnmarkSafety }: {
  meta: KbMeta;
  initial: { title: string; body: string; category: string; language: string; safetyCritical: boolean };
  submitLabel: string; onSubmit: (v: typeof initial) => Promise<void>; onCancel: () => void; canUnmarkSafety: boolean;
}) {
  const ids = { title: useId(), body: useId() };
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validate = () => {
    const e: Record<string, string> = {};
    if (v.title.trim().length < 5) e.title = 'Title must be at least 5 characters.';
    if (v.body.trim().length < 20) e.body = 'Content must be at least 20 characters.';
    return e;
  };
  const shown = Object.keys(errors).length > 0;
  useEffect(() => { if (shown) setErrors(validate()); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  const forcedSafety = v.category === 'safety';
  const lockSafety = forcedSafety || (initial.safetyCritical && !canUnmarkSafety);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true); setError(null);
    try { await onSubmit({ ...v, title: v.title.trim(), body: v.body.trim(), safetyCritical: forcedSafety || v.safetyCritical }); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4 px-5 pb-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>
            {Object.entries(meta.categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Language">
          <Select value={v.language} onChange={(e) => setV({ ...v, language: e.target.value })}>
            {Object.entries(meta.languages).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Title" htmlFor={ids.title} error={errors.title}>
        <Input id={ids.title} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={160} invalid={!!errors.title} />
      </Field>
      <Field label="Content" htmlFor={ids.body} error={errors.body} hint="Plain text. Line breaks are kept. Write short numbered steps for anything a customer must do.">
        <Textarea id={ids.body} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} maxLength={20000} className="min-h-72 font-[inherit]" invalid={!!errors.body} />
      </Field>
      <label className={cx('flex items-start gap-3 rounded-lg p-3 ring-1', v.safetyCritical || forcedSafety ? 'bg-orange-50 ring-orange-200' : 'ring-slate-200')}>
        <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" checked={forcedSafety || v.safetyCritical} disabled={lockSafety}
          onChange={(e) => setV({ ...v, safetyCritical: e.target.checked })} />
        <span className="text-sm">
          <span className="font-medium text-slate-900">Safety-critical</span>
          <span className="block text-slate-600">
            Guidance that affects someone's physical safety (breakdowns in traffic, overheating, accidents, fuel). It needs a second reviewer before it can be published.
            {forcedSafety && ' Always on for the Vehicle safety category.'}
            {!forcedSafety && lockSafety && ' Only a reviewer can remove this marking.'}
          </span>
        </span>
      </label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

export function NewArticlePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const meta = useApi<KbMeta>('/kb/meta');
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'AI Management' }, { label: 'Knowledge base', to: '/ai/knowledge-base' }, { label: 'New article' }]}
        title="New article" description="New articles start as drafts. Nothing is visible outside the editors until a reviewer approves it." />
      <Card className="max-w-3xl">
        <CardHeader title="Article" />
        {meta.error ? <ErrorState error={meta.error} onRetry={meta.reload} compact /> : !meta.data ? <PageLoading /> : (
          <ArticleForm meta={meta.data} canUnmarkSafety submitLabel="Save draft"
            initial={{ title: '', body: '', category: 'faq', language: 'en', safetyCritical: false }}
            onCancel={() => navigate('/ai/knowledge-base')}
            onSubmit={async (v) => {
              const r = await api<{ id: number }>('/kb', { method: 'POST', body: v });
              toast.success('Draft saved', v.title);
              navigate(`/ai/knowledge-base/${r.id}`, { replace: true });
            }} />
        )}
      </Card>
    </>
  );
}

type Confirm = null | 'submit' | 'approve' | 'reject' | 'archive' | 'restore';

export default function ArticlePage() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const meta = useApi<KbMeta>('/kb/meta');
  const { data, error, reload } = useApi<EditorView | ReaderView>(`/kb/${id}`);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<'working' | 'live'>('working');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const action = useMutation((path: string, note: string) => api(`/kb/${id}/${path}`, { method: 'POST', body: { note: note || undefined } }));

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data || !meta.data) return <PageLoading />;
  const cat = meta.data.categories[data.article.category] ?? data.article.category;
  const lang = meta.data.languages[data.article.language] ?? data.article.language;
  const crumbs = [{ label: 'AI Management' }, { label: 'Knowledge base', to: '/ai/knowledge-base' }];

  if (!data.editor) {
    return (
      <>
        <PageHeader breadcrumbs={[...crumbs, { label: data.live.title }]} title={data.live.title}
          description={`${cat} · ${lang} · published ${fmtRelative(data.live.published_at)}`} />
        <Card className="max-w-3xl pt-5">
          {data.article.safety_critical && <div className="px-5 pb-3"><SafetyBadge /></div>}
          <ArticleBody title={data.live.title} body={data.live.body} />
        </Card>
      </>
    );
  }

  const { article: a, live, allowed } = data;
  const showLive = view === 'live' && live;

  const CONFIRMS: Record<Exclude<Confirm, null>, { title: string; description: string; label: string; tone?: 'danger'; reason?: { label: string; required: boolean; minLength?: number; placeholder?: string }; path: string; done: string }> = {
    submit: { title: 'Submit for review?', description: a.safety_critical ? 'This is safety-critical, so a reviewer other than you must approve it.' : 'A reviewer will check it before it goes live.', label: 'Submit', path: 'submit', done: 'Submitted for review', reason: { label: 'Note for the reviewer', required: false } },
    approve: { title: `Publish version ${a.version}?`, description: live ? `This replaces the live version ${live.version} for everyone who reads the knowledge base.` : 'This makes the article visible to everyone who reads the knowledge base.', label: 'Approve & publish', path: 'approve', done: 'Published', reason: { label: 'Review note', required: false } },
    reject: { title: 'Send back for changes?', description: 'The article returns to draft. The live version, if any, is not affected.', label: 'Send back', path: 'reject', done: 'Sent back to the author', reason: { label: 'What needs to change', required: true, minLength: 5 } },
    archive: { title: 'Archive this article?', description: 'It is removed from the knowledge base immediately, including any live version. It can be restored later as a draft.', label: 'Archive', tone: 'danger', path: 'archive', done: 'Archived', reason: { label: 'Reason', required: true, minLength: 5 } },
    restore: { title: 'Restore as a draft?', description: 'It comes back as a draft and must be reviewed again before it is visible.', label: 'Restore', path: 'restore', done: 'Restored as draft' },
  };
  const cfg = confirm ? CONFIRMS[confirm] : null;

  return (
    <>
      <PageHeader breadcrumbs={[...crumbs, { label: a.title }]}
        title={a.title}
        description={<span className="flex flex-wrap items-center gap-2"><KbStatusBadge status={a.status} />{a.safety_critical && <SafetyBadge />}{a.is_demo ? <Badge tone="amber">Demo</Badge> : null}<span>{cat} · {lang} · v{a.version}</span></span>}
        actions={!editing && <>
          {allowed.edit && <Button icon={<Pencil className="size-4" />} onClick={() => { setEditing(true); setView('working'); }}>Edit</Button>}
          {allowed.submit && <Button variant="primary" icon={<Send className="size-4" />} onClick={() => setConfirm('submit')}>Submit for review</Button>}
          {allowed.reject && <Button icon={<Undo2 className="size-4" />} onClick={() => setConfirm('reject')}>Send back</Button>}
          {allowed.approve && <Button variant="primary" icon={<Check className="size-4" />} onClick={() => setConfirm('approve')}>Approve & publish</Button>}
          {allowed.restore && <Button icon={<RotateCcw className="size-4" />} onClick={() => setConfirm('restore')}>Restore</Button>}
          {allowed.archive && <Button variant="danger-soft" icon={<Archive className="size-4" />} onClick={() => setConfirm('archive')}>Archive</Button>}
        </>} />

      <div className="mb-6 space-y-3">
        {allowed.approveBlockedReason && (
          <div className="flex gap-3 rounded-xl bg-orange-50 p-3.5 text-sm text-orange-900 ring-1 ring-orange-200" role="note">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /><p>{allowed.approveBlockedReason}</p>
          </div>
        )}
        {a.status === 'draft' && a.review_note && (
          <div className="flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden /><p><span className="font-semibold">Reviewer feedback:</span> {a.review_note}</p>
          </div>
        )}
        {data.hasUnpublishedChanges && a.status !== 'archived' && (
          <div className="flex gap-3 rounded-xl bg-sky-50 p-3.5 text-sm text-sky-900 ring-1 ring-sky-200" role="note">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>Readers still see <span className="font-semibold">version {live!.version}</span>. The changes below go live only when a reviewer approves them.</p>
          </div>
        )}
        {a.status === 'in_review' && !can('kb.approve') && (
          <p className="text-sm text-slate-500">Waiting for review. Submitted by {a.submitted_by_name ?? '—'} {fmtRelative(a.submitted_at)}. Editing it will withdraw it from review.</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          {editing ? (
            <>
              <CardHeader title={`Edit (will become v${a.version + 1}, draft)`} />
              <ArticleForm meta={meta.data} canUnmarkSafety={can('kb.approve')} submitLabel="Save draft"
                initial={{ title: a.title, body: a.body, category: a.category, language: a.language, safetyCritical: a.safety_critical }}
                onCancel={() => setEditing(false)}
                onSubmit={async (v) => {
                  await api(`/kb/${a.id}`, { method: 'PATCH', body: v });
                  toast.success('Draft saved', a.status === 'in_review' ? 'Withdrawn from review; submit it again when ready.' : undefined);
                  setEditing(false); reload();
                }} />
            </>
          ) : (
            <>
              {live && data.hasUnpublishedChanges ? (
                <Tabs label="Version" value={view} onChange={setView}
                  tabs={[{ value: 'working', label: `Working copy · v${a.version}` }, { value: 'live', label: `Live · v${live.version}` }]} />
              ) : <div className="h-5" />}
              {showLive ? <div className="pt-5"><ArticleBody title={live.title} body={live.body} /></div> : <div className={live && data.hasUnpublishedChanges ? 'pt-5' : ''}><ArticleBody title={a.title} body={a.body} /></div>}
            </>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Publication" />
            <dl className="space-y-2 px-5 pb-5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Live version</dt><dd className="text-slate-900">{live ? `v${live.version}` : 'Not published'}</dd></div>
              {live && <div className="flex justify-between gap-3"><dt className="text-slate-500">Approved by</dt><dd className="text-right text-slate-900">{live.published_by_name ?? '—'}<br /><span className="text-xs text-slate-500">{fmtDateTime(live.published_at)}</span></dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Last edited by</dt><dd className="text-right text-slate-900">{a.last_edited_by_name ?? '—'}<br /><span className="text-xs text-slate-500">{fmtDateTime(a.updated_at)}</span></dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Created by</dt><dd className="text-slate-900">{a.created_by_name ?? '—'}</dd></div>
            </dl>
          </Card>
          <Card>
            <CardHeader title="History" />
            <ol className="space-y-3 px-5 pb-5">
              {data.revisions.map((r) => (
                <li key={r.id} className="text-sm">
                  <p className="text-slate-800"><span className="font-medium">{r.staff_name ?? 'Someone'}</span> {EVENT_LABEL[r.event] ?? r.event} <span className="text-slate-400">v{r.version}</span></p>
                  {r.note && <p className="mt-0.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">{r.note}</p>}
                  <p className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {cfg && (
        <ConfirmDialog open onClose={() => setConfirm(null)} title={cfg.title} description={cfg.description} confirmLabel={cfg.label} tone={cfg.tone} reason={cfg.reason}
          onConfirm={async (note) => {
            await action.run(cfg.path, note);
            toast.success(cfg.done, a.title);
            reload();
          }} />
      )}
    </>
  );
}
