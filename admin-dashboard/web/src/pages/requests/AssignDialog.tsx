import { useEffect, useState } from 'react';
import { AlertCircle, Check, MapPin, Star } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { api } from '../../lib/api';
import type { Candidate } from '../../lib/types';
import { Badge, Button, Field, Textarea, cx } from '../../components/ui/primitives';
import { Modal } from '../../components/ui/Modal';
import { ErrorState } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';

export function AssignDialog({ open, onClose, onDone, requestId, reassign, currentMechanic }: {
  open: boolean; onClose: () => void; onDone: () => void; requestId: string; reassign: boolean; currentMechanic: string | null;
}) {
  const toast = useToast();
  const { data, error, reload } = useApi<{ items: Candidate[]; eligibleCount: number; verifiedCount: number }>(open ? `/requests/${requestId}/candidates` : null);
  const [selected, setSelected] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Opening the dialog switches the path from null, which triggers a fresh fetch.
  useEffect(() => { if (open) { setSelected(null); setNote(''); setFormError(null); setShowAll(false); } }, [open]);

  const items = data?.items ?? [];
  const visible = showAll ? items : items.filter((c) => c.eligible);

  const submit = async () => {
    if (!selected) { setFormError('Select a mechanic.'); return; }
    if (reassign && note.trim().length < 5) { setFormError('Give a reason for reassigning (at least 5 characters).'); return; }
    setBusy(true);
    setFormError(null);
    try {
      await api(`/requests/${requestId}/assign`, { method: 'POST', body: { mechanicId: selected, note: note.trim() || undefined } });
      toast.success(reassign ? 'Mechanic reassigned' : 'Mechanic assigned', `${items.find((c) => c.id === selected)?.name} → ${requestId}`);
      onDone();
    } catch (e) {
      setFormError((e as Error).message);
      reload();
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} locked={busy} size="lg"
      title={reassign ? 'Reassign mechanic' : 'Assign a mechanic'}
      description={reassign ? `Currently assigned: ${currentMechanic}. The new mechanic replaces them on this request.`
        : 'Verified mechanics who are online and not on another job, nearest first. Distance is from the mechanic\'s registered base.'}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" loading={busy} onClick={submit} disabled={!selected}>{reassign ? 'Reassign' : 'Assign'}</Button>
      </>}>
      {error ? <ErrorState error={error} onRetry={reload} compact /> : !data ? (
        <p className="py-8 text-center text-sm text-slate-500">Finding available mechanics…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">{data.eligibleCount} available of {data.verifiedCount} verified{data.verifiedCount > items.length ? ` · showing nearest ${items.length}` : ''}</p>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="size-3.5 rounded border-slate-300" />
              Show unavailable
            </label>
          </div>
          {visible.length === 0 ? (
            <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
              No verified mechanic is online and free right now. Tick “Show unavailable” to see who could become available, or try again shortly.
            </div>
          ) : (
            <ul role="radiogroup" aria-label="Mechanics" className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {visible.map((c) => {
                const isSel = selected === c.id;
                return (
                  <li key={c.id}>
                    <button type="button" role="radio" aria-checked={isSel} disabled={!c.eligible} onClick={() => setSelected(c.id)}
                      className={cx('flex w-full items-start gap-3 rounded-lg p-3 text-left ring-1 transition-colors',
                        isSel ? 'bg-accent-50 ring-2 ring-accent-500' : 'ring-slate-200 hover:bg-slate-50',
                        !c.eligible && 'cursor-not-allowed opacity-60 hover:bg-transparent')}>
                      <span className={cx('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border', isSel ? 'border-accent-600 bg-accent-600 text-white' : 'border-slate-300')}>
                        {isSel && <Check className="size-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-slate-900">{c.name}</span>
                          {!c.has_category && <Badge tone="amber">Doesn't list this service</Badge>}
                          {c.issues.map((i) => <Badge key={i} tone="neutral">{i}</Badge>)}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="flex items-center gap-1"><MapPin className="size-3" />{[c.area, c.city].filter(Boolean).join(', ')}</span>
                          {c.rating_avg != null && <span className="flex items-center gap-1"><Star className="size-3 fill-amber-400 text-amber-400" />{c.rating_avg}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-medium text-slate-900 tabular">{c.distance_km != null ? `${c.distance_km} km` : '—'}</span>
                        {c.distance_km != null && <span className={cx('block text-[11px]', c.within_radius ? 'text-emerald-700' : 'text-slate-400')}>{c.within_radius ? 'within radius' : 'outside radius'}</span>}
                        {c.distance_basis && <span className="block text-[11px] text-slate-400">{c.distance_basis === 'live' ? 'from live position' : 'from workshop base'}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Field label={reassign ? <>Reason for reassigning <span className="text-red-600">*</span></> : <>Note <span className="text-slate-400">(optional)</span></>} htmlFor="assign-note">
            <Textarea id="assign-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
              placeholder={reassign ? 'e.g. Original mechanic stuck in traffic, customer waiting 40 min' : 'e.g. Customer confirmed location by phone'} />
          </Field>
          {formError && <p className="flex gap-2 text-sm text-red-700" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" />{formError}</p>}
        </div>
      )}
    </Modal>
  );
}
