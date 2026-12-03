import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertOctagon, ClipboardList, FlaskConical, Info, MapPinOff, Pause, Play, Radio, RefreshCw, UserX, Wrench } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { qs } from '../../lib/api';
import { fmtNumber, fmtRelative, REQUEST_STATUS_LABEL } from '../../lib/format';
import type { TrackingSnapshot } from '../../lib/types';
import { useAuth } from '../../auth/AuthContext';
import { Badge, Button, Card, Select, cx } from '../../components/ui/primitives';
import { PageHeader, Tabs } from '../../components/ui/Layout';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { PriorityBadge, RequestStatusBadge } from '../../components/ui/StatusBadge';
import { StatTile } from '../../components/ui/StatTile';

const POLL_MS = 30_000;
const DEFAULT_CENTER: L.LatLngExpression = [18.52, 73.86]; // Pune
type Req = TrackingSnapshot['requests'][number];
type Mech = TrackingSnapshot['mechanics'][number];

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// Marker shapes carry meaning alongside colour: requests are pins, mechanics are squares, stale is hollow.
function requestIcon(r: Req) {
  const tone = r.priority === 'emergency' ? 'bg-red-600' : !r.mechanic_id ? 'bg-amber-500' : 'bg-blue-600';
  const glyph = r.priority === 'emergency' ? '!' : !r.mechanic_id ? '?' : '';
  return L.divIcon({
    className: '', iconSize: [22, 28], iconAnchor: [11, 27], popupAnchor: [0, -24],
    html: `<div class="relative flex size-[22px] items-center justify-center rounded-full rounded-br-none rotate-45 ${tone} ring-2 ring-white shadow">
      <span class="-rotate-45 text-[11px] font-bold text-white">${glyph}</span></div>`,
  });
}
function mechanicIcon(m: Mech) {
  const fresh = m.position?.fresh;
  const cls = !fresh ? 'bg-white ring-2 ring-slate-400' : m.state === 'assigned' ? 'bg-violet-600 ring-2 ring-white' : 'bg-emerald-600 ring-2 ring-white';
  return L.divIcon({
    className: '', iconSize: [16, 16], iconAnchor: [8, 8], popupAnchor: [0, -8],
    html: `<div class="size-4 rounded-[4px] shadow ${cls}"></div>`,
  });
}

function requestPopup(r: Req) {
  return `<div class="space-y-1 text-xs">
    <p class="font-semibold text-slate-900">${esc(r.id)}${r.priority === 'emergency' ? ' · <span class="text-red-600">Emergency</span>' : ''}</p>
    <p class="text-slate-600">${esc(r.category)} · ${esc(REQUEST_STATUS_LABEL[r.status])}</p>
    ${r.customer_name ? `<p class="text-slate-600">Customer: ${esc(r.customer_name)}</p>` : ''}
    <p class="text-slate-600">${r.mechanic_name ? `Mechanic: ${esc(r.mechanic_name)}${r.mechanic_distance_km != null ? ` · ${esc(r.mechanic_distance_km)} km away` : ''}` : '<span class="text-amber-700">No mechanic assigned</span>'}</p>
    <p class="text-slate-400">Raised ${esc(fmtRelative(r.created_at))}</p>
    <a href="/requests/${encodeURIComponent(r.id)}" data-nav class="font-medium text-blue-600">Open request →</a></div>`;
}
function mechanicPopup(m: Mech) {
  const p = m.position!;
  return `<div class="space-y-1 text-xs">
    <p class="font-semibold text-slate-900">${esc(m.name)}</p>
    <p class="text-slate-600">${m.state === 'assigned' ? `On job ${esc(m.active_request_id)}` : m.state === 'available' ? 'Available' : 'Offline'}</p>
    <p class="${p.fresh ? 'text-emerald-700' : 'text-amber-700'}">Position ${p.fresh ? 'updated' : 'last seen'} ${esc(fmtRelative(p.updated_at))}${p.fresh ? '' : ' (stale)'}</p>
    <a href="/mechanics/${m.id}" data-nav class="font-medium text-blue-600">Open profile →</a></div>`;
}

export default function TrackingPage() {
  const { can, meta } = useAuth();
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const [city, setCity] = useState('');
  const [auto, setAuto] = useState(true);
  const [tab, setTab] = useState<'requests' | 'mechanics'>('requests');
  const [show, setShow] = useState({ requests: true, available: true, assigned: true, stale: false });
  const { data, error, loading, reload } = useApi<TrackingSnapshot>(`/tracking${qs({ city })}`);
  const [, tick] = useState(0);

  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const fittedFor = useRef<string | null>(null);

  // Poll while visible. There is no push channel, so this is a snapshot every 30 s.
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [auto, reload]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    // On touch screens one finger scrolls the page; two fingers move the map.
    const map = L.map(elRef.current, { center: DEFAULT_CENTER, zoom: 11, zoomControl: true, attributionControl: true, dragging: !L.Browser.mobile });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  const visibleMechs = useMemo(() => (data?.mechanics ?? []).filter((m) => m.position && (
    m.position.fresh ? (m.state === 'assigned' ? show.assigned : show.available) : show.stale)), [data, show]);

  useEffect(() => {
    const map = mapRef.current, layer = layerRef.current;
    if (!map || !layer || !data) return;
    layer.clearLayers();
    markers.current.clear();
    const pts: L.LatLngExpression[] = [];
    const mechById = new Map(data.mechanics.map((m) => [m.id, m]));

    if (show.requests) {
      for (const r of data.requests) {
        if (r.lat == null || r.lng == null) continue;
        const mk = L.marker([r.lat, r.lng], { icon: requestIcon(r), zIndexOffset: r.priority === 'emergency' ? 1000 : 500, title: r.id, alt: `Request ${r.id}` })
          .bindPopup(requestPopup(r)).addTo(layer);
        markers.current.set(`r:${r.id}`, mk);
        pts.push([r.lat, r.lng]);
        const m = r.mechanic_id ? mechById.get(r.mechanic_id) : undefined;
        if (m?.position?.fresh && show.assigned) {
          L.polyline([[m.position.lat, m.position.lng], [r.lat, r.lng]], { color: '#7c3aed', weight: 2, dashArray: '4 6', opacity: 0.7 }).addTo(layer);
        }
      }
    }
    for (const m of visibleMechs) {
      const p = m.position!;
      const mk = L.marker([p.lat, p.lng], { icon: mechanicIcon(m), title: m.name, alt: `Mechanic ${m.name}` }).bindPopup(mechanicPopup(m)).addTo(layer);
      markers.current.set(`m:${m.id}`, mk);
      pts.push([p.lat, p.lng]);
    }
    // Fit once per city so polling doesn't keep moving the map under the operator.
    if (fittedFor.current !== city && pts.length) {
      map.fitBounds(L.latLngBounds(pts), { padding: [32, 32], maxZoom: 13 });
      fittedFor.current = city;
    }
  }, [data, show, visibleMechs, city]);

  // Popup links navigate inside the SPA.
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a[data-nav]') as HTMLAnchorElement | null;
      if (!a || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      navRef.current(a.getAttribute('href')!);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, []);

  const focus = (key: string) => {
    const mk = markers.current.get(key);
    if (!mk || !mapRef.current) return;
    mapRef.current.flyTo(mk.getLatLng(), Math.max(mapRef.current.getZoom(), 14), { duration: 0.6 });
    mk.openPopup();
  };

  const requests = useMemo(() => [...(data?.requests ?? [])].sort((a, b) =>
    Number(b.priority === 'emergency') - Number(a.priority === 'emergency') || Number(!b.mechanic_id) - Number(!a.mechanic_id) || a.created_at.localeCompare(b.created_at)), [data]);
  const mechList = useMemo(() => (data?.mechanics ?? []).filter((m) => m.state !== 'offline' || m.position)
    .sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)), [data]);
  const s = data?.summary;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Live Tracking' }, { label: 'Tracking Map' }]} title="Live tracking"
        description="Active requests and where mechanics are, refreshed every 30 seconds."
        actions={<>
          <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" className="sm:w-44">
            <option value="">All cities</option>
            {data?.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Button size="md" onClick={() => setAuto((a) => !a)} icon={auto ? <Pause className="size-4" /> : <Play className="size-4" />}>{auto ? 'Pause' : 'Resume'}</Button>
          <Button size="md" onClick={reload} loading={loading} icon={<RefreshCw className="size-4" />} aria-label="Refresh now" />
        </>} />

      {data?.mode === 'demo' ? (
        <div className="mb-4 flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200" role="note">
          <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">Simulated positions.</span> Requests, mechanics and their positions on this map are demo data, not real people or vehicles.
            {!meta?.integrations.liveLocationFeed && ' The mechanic app does not send live location to this backend yet.'}</p>
        </div>
      ) : !meta?.integrations.liveLocationFeed && (
        <div className="mb-4 flex gap-3 rounded-xl bg-sky-50 p-3.5 text-sm text-sky-900 ring-1 ring-sky-200" role="note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>The mechanic app does not send live location yet, so mechanics appear only once they report a position. Registered workshop addresses are never shown as live positions.</p>
        </div>
      )}

      {error && <Card className="mb-4"><ErrorState error={error} onRetry={reload} compact /></Card>}
      {(
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Active requests" value={s && fmtNumber(s.activeRequests)} icon={<ClipboardList className="size-4" />} to={can('requests.view') ? '/requests/active' : undefined} />
            <StatTile label="Unassigned" value={s && fmtNumber(s.unassigned)} icon={<UserX className="size-4" />} tone={s?.unassigned ? 'warn' : undefined} />
            <StatTile label="Emergency" value={s && fmtNumber(s.emergency)} icon={<AlertOctagon className="size-4" />} tone={s?.emergency ? 'bad' : undefined} />
            <StatTile label="Mechanics available" value={s && fmtNumber(s.mechanicsAvailable)} icon={<Wrench className="size-4" />} hint={s && `${fmtNumber(s.mechanicsAssigned)} on a job`} />
            <StatTile label="Live positions" value={s && fmtNumber(s.liveFresh)} icon={<Radio className="size-4" />} hint={data && `Updated in the last ${data.fresh_minutes} min`} />
            <StatTile label="No live position" value={s && fmtNumber(s.notSharing)} icon={<MapPinOff className="size-4" />} hint={s && `${fmtNumber(s.liveStale)} stale, not shown by default`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
                {([
                  ['requests', 'Requests', <span key="r" className="size-3 rotate-45 rounded-full rounded-br-none bg-blue-600" />],
                  ['available', 'Available mechanics', <span key="a" className="size-3 rounded-[3px] bg-emerald-600" />],
                  ['assigned', 'On a job', <span key="j" className="size-3 rounded-[3px] bg-violet-600" />],
                  ['stale', 'Stale positions', <span key="s" className="size-3 rounded-[3px] bg-white ring-2 ring-slate-400" />],
                ] as const).map(([k, label, sw]) => (
                  <label key={k} className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" className="size-3.5 accent-slate-900" checked={show[k]} onChange={(e) => setShow((v) => ({ ...v, [k]: e.target.checked }))} />
                    {sw}{label}
                  </label>
                ))}
                <span className="flex items-center gap-1.5"><span className="flex size-3 items-center justify-center rounded-full bg-red-600 text-[8px] font-bold text-white">!</span>Emergency</span>
                <span className="flex items-center gap-1.5"><span className="flex size-3 items-center justify-center rounded-full bg-amber-500 text-[8px] font-bold text-white">?</span>Unassigned</span>
                <span className="ml-auto text-slate-400" aria-live="polite">{data ? `Updated ${fmtRelative(data.generated_at)}` : 'Loading…'}{!auto && ' · paused'}</span>
              </div>
              <div ref={elRef} className="h-[420px] w-full bg-slate-100 sm:h-[560px] lg:h-[640px]" role="region" aria-label="Map of active requests and mechanics" />
            </Card>

            <Card className="flex max-h-[704px] flex-col">
              <Tabs label="Map lists" value={tab} onChange={setTab} tabs={[
                { value: 'requests', label: 'Requests', count: data?.requests.length },
                { value: 'mechanics', label: 'Mechanics', count: mechList.length },
              ]} />
              <div className="flex-1 overflow-y-auto">
                {!data ? <p className="p-5 text-sm text-slate-500">Loading…</p>
                  : tab === 'requests' ? (
                    requests.length === 0 ? <EmptyState title="No active requests" description={city ? `Nothing active in ${city}.` : 'Every request is completed or cancelled.'} /> : (
                      <ul className="divide-y divide-slate-100">
                        {requests.map((r) => (
                          <li key={r.id}>
                            <button onClick={() => focus(`r:${r.id}`)} disabled={r.lat == null || !show.requests}
                              className="w-full px-4 py-3 text-left hover:bg-slate-50 disabled:cursor-default">
                              <span className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium text-slate-900 tabular">{r.id}</span>
                                {r.priority !== 'normal' ? <PriorityBadge priority={r.priority} /> : <RequestStatusBadge status={r.status} />}
                              </span>
                              <span className="mt-0.5 block text-xs text-slate-500">{r.category} · {r.city ?? '—'} · {fmtRelative(r.created_at)}</span>
                              <span className={cx('mt-1 block text-xs', r.mechanic_name ? 'text-slate-600' : 'font-medium text-amber-700')}>
                                {r.mechanic_name ? <>{r.mechanic_name}{r.mechanic_distance_km != null ? ` · ${r.mechanic_distance_km} km away` : ' · no live position'}</> : 'Needs a mechanic'}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    mechList.length === 0 ? <EmptyState title="No mechanics online" /> : (
                      <ul className="divide-y divide-slate-100">
                        {mechList.map((m) => {
                          const onMap = !!m.position && markers.current.has(`m:${m.id}`);
                          return (
                            <li key={m.id}>
                              <button onClick={() => focus(`m:${m.id}`)} disabled={!onMap} className="w-full px-4 py-3 text-left hover:bg-slate-50 disabled:cursor-default">
                                <span className="flex items-center justify-between gap-2">
                                  <span className="truncate text-sm font-medium text-slate-900">{m.name}</span>
                                  <Badge tone={m.state === 'assigned' ? 'violet' : m.state === 'available' ? 'green' : 'neutral'}>
                                    {m.state === 'assigned' ? 'On a job' : m.state === 'available' ? 'Available' : 'Offline'}
                                  </Badge>
                                </span>
                                <span className="mt-0.5 block text-xs text-slate-500">{[m.area, m.city].filter(Boolean).join(', ')}</span>
                                <span className={cx('mt-1 block text-xs', !m.position ? 'text-slate-400' : m.position.fresh ? 'text-emerald-700' : 'text-amber-700')}>
                                  {!m.sharing ? 'Location sharing off' : !m.position ? 'No position reported' : m.position.fresh ? `Live · ${fmtRelative(m.position.updated_at)}` : `Stale · last seen ${fmtRelative(m.position.updated_at)}`}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )
                  )}
              </div>
              {data && can('requests.view') && <div className="border-t border-slate-100 px-4 py-2.5 text-xs"><Link to="/requests/active" className="font-medium text-accent-600">All active requests →</Link></div>}
            </Card>
          </div>
          <p className="mt-3 text-xs text-slate-400">Map data © OpenStreetMap contributors. Customer pins show the location given with the request.</p>
        </>
      )}
    </>
  );
}
