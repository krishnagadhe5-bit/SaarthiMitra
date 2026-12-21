import { useEffect, useState } from 'react';
import { FileSpreadsheet, MapPin, Pencil, Upload } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../hooks/useApi';
import { useFilters, useSearchBox } from '../../hooks/useFilters';
import { api, apiUpload, qs } from '../../lib/api';
import { fmtNumber } from '../../lib/format';
import { Badge, Button, Card, Field, Input, Select, Textarea } from '../../components/ui/primitives';
import { FilterBar, PageHeader, SearchInput } from '../../components/ui/Layout';
import { DataTable, Pagination, type Column } from '../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/States';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';

export interface Garage {
  id: number; ref: string | null; name: string; owner_name: string | null; phone: string; address: string | null; city: string | null;
  repairs: string | null; lat: number | null; lng: number | null; visible: number; notes: string | null; travel_area: string | null; travel_km: number | null; created_at: string; updated_at: string;
}
interface GaragePage { items: Garage[]; total: number; page: number; pageSize: number; filters: { cities: string[] }; counts: { total: number; visible: number }; travelAreas: string[] }
interface ImportResult { dryRun: boolean; total: number; added: number; updated: number; unchanged: number; skipped: number; errors: { line: number; message: string }[] }

const KEYS = ['q', 'visible', 'city'] as const;
const phoneText = (p: string) => (p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p);

export default function GaragesPage() {
  const { can } = useAuth();
  const manage = can('mechanics.manage');
  const toast = useToast();
  const { values, page, set, clear, active } = useFilters(KEYS);
  const [text, setText] = useSearchBox(values.q, (q) => set({ q }));
  const { data, error, loading, reload } = useApi<GaragePage>(`/garages${qs({ ...values, page, pageSize: 50 })}`);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<Garage | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);

  const toggle = async (g: Garage) => {
    setToggling(g.id);
    try {
      await api(`/garages/${g.id}`, { method: 'PATCH', body: { visible: !g.visible } });
      toast.success(g.visible ? `${g.name} is now hidden from drivers` : `${g.name} is now shown to drivers`);
      reload();
    } catch (e) { toast.error('Could not change it', (e as Error).message); } finally { setToggling(null); }
  };

  const columns: Column<Garage>[] = [
    { key: 'ref', header: 'Ref', hideBelow: 'sm', cell: (g) => <span className="tabular text-xs text-slate-500">{g.ref ?? '—'}</span> },
    {
      key: 'name', header: 'Garage', cell: (g) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{g.name}</p>
          <p className="truncate text-xs text-slate-500">{g.owner_name ?? 'Owner not known'}</p>
          {(g.travel_area || g.travel_km) && <Badge tone="green" className="mt-1">Comes to driver: {g.travel_area ?? `${g.travel_km} km`}</Badge>}
        </div>
      ),
    },
    { key: 'phone', header: 'Mobile', cell: (g) => <a className="tabular whitespace-nowrap text-slate-700 hover:underline" href={`tel:${g.phone}`}>{phoneText(g.phone)}</a> },
    { key: 'city', header: 'City', hideBelow: 'md', cell: (g) => <span className="text-slate-700">{g.city ?? '—'}</span> },
    { key: 'repairs', header: 'Repairs', hideBelow: 'lg', cell: (g) => <span className="line-clamp-2 max-w-72 text-xs text-slate-600">{g.repairs ?? '—'}</span> },
    {
      key: 'map', header: 'Map', hideBelow: 'xl', cell: (g) => g.lat == null ? <span className="text-xs text-slate-500">No fixed place</span> : (
        <a className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline" href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noreferrer">
          <MapPin className="size-3.5" aria-hidden />Open
        </a>
      ),
    },
    {
      key: 'visible', header: 'Drivers see it', cell: (g) => manage ? (
        <Button size="sm" variant={g.visible ? 'secondary' : 'danger-soft'} loading={toggling === g.id} onClick={() => toggle(g)}
          aria-label={`${g.visible ? 'Hide' : 'Show'} ${g.name} ${g.visible ? 'from' : 'to'} drivers`}>
          {g.visible ? 'Shown' : 'Hidden'}
        </Button>
      ) : <Badge tone={g.visible ? 'green' : 'neutral'}>{g.visible ? 'Shown' : 'Hidden'}</Badge>,
    },
    ...(manage ? [{ key: 'edit', header: '', cell: (g: Garage) => <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(g)} aria-label={`Edit ${g.name}`}>Edit</Button> }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Surveyed garages"
        description="Garages your team surveyed. Drivers see the shown ones in 'mechanics nearby' within the distance they choose, with Call and Directions."
        actions={manage ? <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import from Excel</Button> : undefined}
      />
      <Card>
        {data && (
          <p className="px-4 pt-4 text-sm text-slate-600">
            {fmtNumber(data.counts.total)} garages · <span className="font-medium text-emerald-700">{fmtNumber(data.counts.visible)} shown to drivers</span> · {fmtNumber(data.counts.total - data.counts.visible)} hidden
          </p>
        )}
        <FilterBar>
          <SearchInput value={text} onChange={setText} placeholder="Search name, owner, mobile, Ref or address" className="sm:w-80" />
          <Select value={values.visible} onChange={(e) => set({ visible: e.target.value })} aria-label="Shown to drivers" className="sm:w-44">
            <option value="">All garages</option>
            <option value="1">Shown to drivers</option>
            <option value="0">Hidden</option>
          </Select>
          <Select value={values.city} onChange={(e) => set({ city: e.target.value })} aria-label="City" className="sm:w-44">
            <option value="">All cities</option>
            {data?.filters.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </FilterBar>
        {error ? <ErrorState error={error} onRetry={reload} />
          : !data ? <TableSkeleton />
          : data.items.length === 0 ? (
            <EmptyState icon={<FileSpreadsheet className="size-5" />} title={active ? 'No garages match these filters' : 'No garages yet'}
              description={active ? 'Try a different search or clear the filters.' : 'Import your survey sheet to add garages.'}
              action={active ? <Button size="sm" onClick={clear}>Clear filters</Button> : manage ? <Button size="sm" variant="primary" onClick={() => setImporting(true)}>Import from Excel</Button> : undefined} />
          ) : (
            <>
              <DataTable columns={columns} rows={data.items} rowKey={(g) => g.id} dim={loading} caption="Surveyed garages" />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: String(p) })} />
            </>
          )}
      </Card>
      <ImportDialog open={importing} onClose={() => setImporting(false)} onDone={reload} />
      <EditDialog garage={editing} travelAreas={data?.travelAreas ?? []} onClose={() => setEditing(null)} onDone={reload} />
    </>
  );
}

function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setFile(null); setPreview(null); setErr(null); } }, [open]);

  const check = async (f: File) => {
    setFile(f); setPreview(null); setErr(null); setBusy(true);
    try { setPreview(await apiUpload<ImportResult>('/garages/import?dryRun=1', f)); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const r = await apiUpload<ImportResult>('/garages/import', file);
      toast.success('Garages imported', `${r.added} added, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''}.`);
      onDone(); onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const changes = preview ? preview.added + preview.updated : 0;

  return (
    <Modal open={open} onClose={onClose} locked={busy} size="lg" title="Import garages from Excel"
      description="The first sheet is read. Required columns: Garage name, Mobile, Latitude, Longitude. Optional: Ref, Owner name, Address, City, Repairs, Show to drivers, Call notes, Comes to driver (a distance from the garage like 20 km, or Shiroli-Sangli for the whole road; for the whole road the location may be empty)."
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" loading={busy && !!preview} disabled={!preview || changes === 0} onClick={save}>
          {preview && changes > 0 ? `Import ${changes} garage${changes === 1 ? '' : 's'}` : 'Import'}
        </Button>
      </>}>
      <div className="space-y-4">
        <Field label="Excel file (.xlsx)" htmlFor="garage-file" hint="Nothing is saved until you press Import. A row with the same Ref as before updates that garage.">
          <Input id="garage-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) check(f); }} />
        </Field>
        {busy && !preview && <p className="text-sm text-slate-600">Checking the file…</p>}
        {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        {preview && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[['Rows in file', preview.total], ['Will be added', preview.added], ['Will be updated', preview.updated], ['Already the same', preview.unchanged]].map(([label, n]) => (
                <div key={label} className="rounded-lg bg-slate-50 px-3 py-2">
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="tabular text-lg font-semibold text-slate-900">{fmtNumber(Number(n))}</p>
                </div>
              ))}
            </div>
            {preview.skipped > 0 ? (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <p className="font-medium">{preview.skipped} row{preview.skipped === 1 ? '' : 's'} will be skipped. Fix them in the file and import again:</p>
                <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
                  {preview.errors.map((e) => <li key={e.line}>Line {e.line}: {e.message}</li>)}
                </ul>
              </div>
            ) : <p className="text-sm text-emerald-700">Every row is ready.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

type Form = { name: string; owner_name: string; phone: string; address: string; city: string; repairs: string; lat: string; lng: string; visible: boolean; notes: string; travel_area: string; travel_km: string };
/** Choice in the "Comes to the driver" list for a distance from the garage. */
const BY_KM = 'km';

function EditDialog({ garage, travelAreas, onClose, onDone }: { garage: Garage | null; travelAreas: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!garage) return;
    setErr(null);
    setF({
      name: garage.name, owner_name: garage.owner_name ?? '', phone: garage.phone, address: garage.address ?? '', city: garage.city ?? '',
      repairs: garage.repairs ?? '', lat: String(garage.lat ?? ''), lng: String(garage.lng ?? ''), visible: !!garage.visible, notes: garage.notes ?? '', travel_area: garage.travel_km ? BY_KM : garage.travel_area ?? '', travel_km: String(garage.travel_km ?? ''),
    });
  }, [garage]);
  if (!garage || !f) return null;
  const field = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/garages/${garage.id}`, { method: 'PATCH', body: { ...f, travel_area: f.travel_area === BY_KM ? `${f.travel_km.trim()} km` : f.travel_area } });
      toast.success('Garage saved');
      onDone(); onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <Modal open={!!garage} onClose={onClose} locked={busy} size="lg" title={`Edit ${garage.name}`} description={garage.ref ? `Ref ${garage.ref}` : undefined}
        footer={<>
          <Button variant="danger-soft" onClick={() => setConfirmDelete(true)} disabled={busy} className="mr-auto">Delete</Button>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>Save</Button>
        </>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Garage name" htmlFor="g-name"><Input id="g-name" value={f.name} onChange={field('name')} maxLength={120} /></Field>
          <Field label="Owner name" htmlFor="g-owner"><Input id="g-owner" value={f.owner_name} onChange={field('owner_name')} maxLength={100} /></Field>
          <Field label="Mobile" htmlFor="g-phone" hint="10 digits"><Input id="g-phone" value={f.phone} onChange={field('phone')} inputMode="tel" maxLength={16} /></Field>
          <Field label="City" htmlFor="g-city"><Input id="g-city" value={f.city} onChange={field('city')} maxLength={80} /></Field>
          <Field label="Address" htmlFor="g-address" className="sm:col-span-2"><Input id="g-address" value={f.address} onChange={field('address')} maxLength={300} /></Field>
          <Field label="Repairs" htmlFor="g-repairs" className="sm:col-span-2"><Input id="g-repairs" value={f.repairs} onChange={field('repairs')} maxLength={200} /></Field>
          <Field label="Latitude" htmlFor="g-lat"><Input id="g-lat" value={f.lat} onChange={field('lat')} inputMode="decimal" /></Field>
          <Field label="Longitude" htmlFor="g-lng"><Input id="g-lng" value={f.lng} onChange={field('lng')} inputMode="decimal" /></Field>
          <Field label="Comes to the driver" htmlFor="g-travel" hint="Shown first to drivers this mechanic will travel to, whatever distance they choose. For a whole road, latitude and longitude may be empty." className="sm:col-span-2">
            <Select id="g-travel" value={f.travel_area} onChange={field('travel_area')}>
              <option value="">No, drivers go to the garage</option>
              <option value={BY_KM}>Yes, up to a distance from the garage</option>
              {travelAreas.map((a) => <option key={a} value={a}>Yes, anywhere on {a}</option>)}
            </Select>
          </Field>
          {f.travel_area === BY_KM && (
            <Field label="How far (km from the garage)" htmlFor="g-travel-km"><Input id="g-travel-km" value={f.travel_km} onChange={field('travel_km')} inputMode="numeric" maxLength={3} /></Field>
          )}
          <Field label="Call notes" htmlFor="g-notes" hint="For your team only. Drivers never see this." className="sm:col-span-2">
            <Textarea id="g-notes" value={f.notes} onChange={field('notes')} maxLength={500} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-800 sm:col-span-2">
            <input type="checkbox" className="size-4" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} />
            Show this garage to drivers
          </label>
        </div>
        {err && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      </Modal>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} tone="danger" title="Delete this garage?" confirmLabel="Delete"
        description={<>Drivers will no longer see <b>{garage.name}</b>. To keep it but stop showing it, use Hide instead.</>}
        onConfirm={async () => { await api(`/garages/${garage.id}`, { method: 'DELETE' }); toast.success('Garage deleted'); onDone(); onClose(); }} />
    </>
  );
}
