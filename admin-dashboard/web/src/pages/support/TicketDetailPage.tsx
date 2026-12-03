import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRightLeft, CircleDot, ClipboardList, MessageSquare, Plus, UserCog, Wrench } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useMutation } from '../../hooks/useApi';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import type { SupportMeta, TicketDetail, TicketPriority, TicketStatus } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Avatar, Badge, Button, Card, CardHeader, DescriptionList, Field, Select, Textarea, cx } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState, PageLoading } from '../../components/ui/States';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { AccountBadge, RequestStatusBadge, TICKET_STATUS_LABEL, TicketPriorityBadge, TicketStatusBadge } from '../../components/ui/StatusBadge';

const ACTIVITY_ICON = { created: Plus, note: MessageSquare, status: ArrowRightLeft, assignment: UserCog };

/** What the API requires for each move, mirrored so the dialog can explain it up front. */
function noteRule(from: TicketStatus, to: TicketStatus): { min: number; label: string } | null {
  if (to === 'resolved') return { min: 10, label: 'Resolution: what was done for the customer' };
  if (from === 'resolved' || from === 'closed') return { min: 5, label: 'Reason for reopening' };
  if (to === 'closed') return { min: 5, label: 'Reason for closing without a resolution' };
  return null;
}

export default function TicketDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const manage = can('support.manage');
  const { data, error, reload } = useApi<TicketDetail>(`/support/tickets/${encodeURIComponent(id)}`);
  const { data: meta } = useApi<SupportMeta>('/support/meta');
  const [moveTo, setMoveTo] = useState<TicketStatus | null>(null);
  const [note, setNote] = useState('');
  const noteId = useId();
  const addNote = useMutation((body: string) => api(`/support/tickets/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { body } }));
  const patch = useMutation((path: string, body: unknown) => api(`/support/tickets/${encodeURIComponent(id)}/${path}`, { method: 'POST', body }));

  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;
  const { ticket: t, customer, request, mechanic, activity, assignee, allowed } = data;
  const isComplaint = t.type === 'complaint';
  const base = isComplaint ? '/support/complaints' : '/support/tickets';
  const open = ['open', 'in_progress', 'waiting'].includes(t.status);

  const submitNote = async (e: FormEvent) => {
    e.preventDefault();
    if (note.trim().length < 2) return;
    try {
      await addNote.run(note.trim());
      setNote('');
      reload();
    } catch { /* inline */ }
  };
  const change = async (path: 'assign' | 'priority', body: unknown, msg: string) => {
    try { await patch.run(path, body); toast.success(msg, t.id); reload(); } catch (e) { toast.error('Could not update ticket', (e as Error).message); }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Customer Support' }, { label: isComplaint ? 'Complaints' : 'Support Tickets', to: base }, { label: t.id }]}
        title={t.subject}
        description={<span className="flex flex-wrap items-center gap-2">
          <span className="tabular">{t.id}</span> · {t.category_label} · Raised {fmtDateTime(t.created_at)} via {t.channel}
          {t.is_demo ? <Badge tone="amber">Demo</Badge> : null}
        </span>}
        actions={<><TicketPriorityBadge priority={t.priority} /><TicketStatusBadge status={t.status} /></>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Description" />
            <p className="whitespace-pre-wrap px-5 pb-5 text-sm text-slate-700">{t.description}</p>
            {t.resolution && (
              <div className="mx-5 mb-5 rounded-lg bg-emerald-50 p-3 ring-1 ring-emerald-200">
                <p className="text-xs font-medium text-emerald-800">Resolution{t.resolved_at && ` · ${fmtDateTime(t.resolved_at)}`}</p>
                <p className="mt-1 text-sm text-emerald-900">{t.resolution}</p>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Activity" description="Internal: notes are visible to staff only, never to the customer." />
            <ol className="px-5 pb-2">
              {activity.map((a, i) => {
                const Icon = ACTIVITY_ICON[a.kind] ?? CircleDot;
                return (
                  <li key={a.id} className="relative flex gap-3 pb-5">
                    {i < activity.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-1.25rem)] w-px bg-slate-200" aria-hidden />}
                    <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full ring-1',
                      a.kind === 'note' ? 'bg-accent-50 text-accent-700 ring-accent-200' : 'bg-slate-50 text-slate-500 ring-slate-200')}>
                      <Icon className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{a.staff_name ?? 'System'}</span>
                        {' · '}{a.kind === 'note' ? 'added a note' : a.kind === 'created' ? 'created the ticket' : a.kind === 'assignment' ? 'changed assignment' : 'updated'}
                        {' · '}<time dateTime={a.created_at} title={fmtDateTime(a.created_at)}>{fmtRelative(a.created_at)}</time>
                      </p>
                      {a.body && <p className={cx('mt-1 whitespace-pre-wrap text-sm', a.kind === 'note' ? 'rounded-lg bg-slate-50 p-2.5 text-slate-800' : 'text-slate-600')}>{a.body}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
            {manage && (
              <form onSubmit={submitNote} className="border-t border-slate-100 p-5">
                <label htmlFor={noteId} className="sr-only">Internal note</label>
                <Textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000}
                  placeholder="Add an internal note: calls made, what the customer said, next steps…" />
                {addNote.error && <p className="mt-1.5 text-xs text-red-600" role="alert">{addNote.error}</p>}
                <div className="mt-2 flex justify-end">
                  <Button type="submit" size="sm" variant="primary" loading={addNote.loading} disabled={note.trim().length < 2}>Add note</Button>
                </div>
              </form>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {manage && (
            <Card>
              <CardHeader title="Manage" />
              <div className="space-y-4 px-5 pb-5">
                <Field label="Status">
                  <div className="flex flex-wrap gap-2">
                    {allowed.transitions.map((s) => (
                      <Button key={s} size="sm" variant={s === 'resolved' ? 'primary' : 'secondary'} onClick={() => setMoveTo(s)}>
                        {['resolved', 'closed'].includes(t.status) && s === 'in_progress' ? 'Reopen' : `Move to ${TICKET_STATUS_LABEL[s]}`}
                      </Button>
                    ))}
                  </div>
                </Field>
                <Field label="Assigned to">
                  <Select value={assignee?.id ?? ''} disabled={patch.loading || !meta}
                    onChange={(e) => change('assign', { staffId: e.target.value ? Number(e.target.value) : null }, e.target.value ? 'Ticket assigned' : 'Ticket unassigned')}>
                    <option value="">Unassigned</option>
                    {meta?.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </Select>
                </Field>
                <Field label="Priority" hint={open ? undefined : 'Priority is fixed once a ticket is resolved or closed.'}>
                  <Select value={t.priority} disabled={patch.loading || !open}
                    onChange={(e) => change('priority', { priority: e.target.value as TicketPriority }, 'Priority updated')}>
                    <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
                  </Select>
                </Field>
              </div>
            </Card>
          )}
          {!manage && (
            <Card>
              <CardHeader title="Assignment" />
              <p className="px-5 pb-5 text-sm text-slate-700">{assignee?.name ?? 'Unassigned'}</p>
            </Card>
          )}

          <Card>
            <CardHeader title="Customer" actions={can('users.view') && <Link to={`/users/${customer.id}`} className="text-xs font-medium text-accent-600 hover:text-accent-700">View profile</Link>} />
            <div className="px-5 pb-5">
              <div className="mb-4 flex items-center gap-3">
                <Avatar name={customer.name} />
                <div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{customer.name}</p><p className="text-xs text-slate-500">{customer.city ?? '—'}</p></div>
                <AccountBadge status={customer.status as 'active' | 'inactive'} blocked={customer.blocked} />
              </div>
              <DescriptionList items={[
                { label: 'Phone', value: customer.contact_masked ? customer.phone : <a href={`tel:${customer.phone.replace(/\s/g, '')}`} className="hover:text-accent-600">{customer.phone}</a> },
                { label: 'Email', value: customer.email },
              ]} />
              {customer.contact_masked && <p className="mt-3 text-xs text-slate-400">Contact details are hidden for your role.</p>}
            </div>
          </Card>

          {(request || t.request_id) && (
            <Card>
              <CardHeader title="Related request" />
              {request ? (
                <div className="px-5 pb-5">
                  <Link to={`/requests/${request.id}`} className="flex items-center gap-2 font-medium text-slate-900 hover:text-accent-600">
                    <ClipboardList className="size-4 text-slate-400" /> <span className="tabular">{request.id}</span>
                  </Link>
                  <DescriptionList className="mt-3" items={[
                    { label: 'Status', value: <RequestStatusBadge status={request.status} /> },
                    { label: 'Service', value: request.category },
                    { label: 'Raised', value: fmtDateTime(request.created_at) },
                    { label: 'Mechanic', value: request.mechanic_name },
                  ]} />
                </div>
              ) : <p className="px-5 pb-5 text-sm text-slate-500"><span className="tabular">{t.request_id}</span> (your role can't open requests)</p>}
            </Card>
          )}
          {mechanic && (
            <Card>
              <CardHeader title="Mechanic involved" actions={can('mechanics.view') && <Link to={`/mechanics/${mechanic.id}`} className="text-xs font-medium text-accent-600 hover:text-accent-700">View profile</Link>} />
              <p className="flex items-center gap-2 px-5 pb-5 text-sm text-slate-800"><Wrench className="size-4 text-slate-400" />{mechanic.name}{mechanic.business_name && <span className="text-slate-400">· {mechanic.business_name}</span>}</p>
            </Card>
          )}
        </div>
      </div>

      <StatusDialog ticketId={t.id} from={t.status} to={moveTo} onClose={() => setMoveTo(null)} onDone={(s) => { toast.success(`Ticket ${TICKET_STATUS_LABEL[s].toLowerCase()}`, t.id); reload(); }} />
    </>
  );
}

function StatusDialog({ ticketId, from, to, onClose, onDone }: {
  ticketId: string; from: TicketStatus; to: TicketStatus | null; onClose: () => void; onDone: (s: TicketStatus) => void;
}) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const fieldId = useId();
  const { run, loading } = useMutation((body: unknown) => api(`/support/tickets/${encodeURIComponent(ticketId)}/status`, { method: 'POST', body }));
  useEffect(() => { if (to) { setText(''); setErr(null); } }, [to]);
  if (!to) return null;
  const rule = noteRule(from, to);

  const submit = async () => {
    const v = text.trim();
    if (rule && v.length < rule.min) { setErr(`Please enter at least ${rule.min} characters.`); return; }
    try {
      await run({ status: to, note: v || undefined });
      onClose();
      onDone(to);
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Modal open onClose={onClose} locked={loading} size="sm" title={`${TICKET_STATUS_LABEL[from]} → ${TICKET_STATUS_LABEL[to]}`}
      footer={<><Button onClick={onClose} disabled={loading}>Cancel</Button><Button variant="primary" loading={loading} onClick={submit}>Confirm</Button></>}>
      <Field label={<>{rule?.label ?? 'Note'}{rule ? <span className="text-red-600"> *</span> : <span className="text-slate-400"> (optional)</span>}</>} htmlFor={fieldId} error={err}>
        <Textarea id={fieldId} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} invalid={!!err}
          placeholder={to === 'waiting' ? 'e.g. Asked the customer for the payment receipt' : undefined} />
      </Field>
      {to === 'resolved' && <p className="mt-3 text-xs text-slate-500">The customer is not notified automatically. The app doesn't receive ticket updates yet.</p>}
    </Modal>
  );
}
