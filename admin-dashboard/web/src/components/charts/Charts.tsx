import { useState, type ReactNode } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { BarChart3, Table2 } from 'lucide-react';
import { Card, CardHeader, cx } from '../ui/primitives';
import { fmtNumber } from '../../lib/format';

// Tokens from the validated reference palette (light mode).
export const C = {
  s1: '#257de0', s2: '#f47230', grid: '#e7e7e7', axis: '#c2c2c2', ink2: '#666666', ink1: '#191919', surface: '#ffffff',
};
const tick = { fill: C.ink2, fontSize: 11 };
const compact = (v: number) => (v >= 10000 ? `${Math.round(v / 1000)}K` : fmtNumber(v));

/* ---------------- Card with chart / table toggle ---------------- */
export interface TableSpec { columns: string[]; rows: (string | number)[][] }

export function ChartCard({ title, description, children, table, legend, className, empty }: {
  title: string; description?: ReactNode; children: ReactNode; table: TableSpec; legend?: ReactNode; className?: string; empty?: boolean;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card className={cx('flex flex-col', className)}>
      <CardHeader title={title} description={description} actions={
        <div className="flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label={`${title} view`}>
          {(['chart', 'table'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} aria-pressed={view === v} aria-label={v === 'chart' ? 'Chart view' : 'Table view'}
              className={cx('rounded-md p-1.5', view === v ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700')}>
              {v === 'chart' ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
            </button>
          ))}
        </div>
      } />
      {legend && view === 'chart' && <div className="px-5 pb-1">{legend}</div>}
      <div className="flex-1 px-3 pb-4">
        {empty ? (
          <div className="flex h-[220px] items-center justify-center text-sm text-slate-500">No data for this period yet.</div>
        ) : view === 'chart' ? children : (
          <div className="max-h-[260px] overflow-auto px-2">
            <table className="w-full text-left text-xs tabular">
              <thead className="sticky top-0 bg-white"><tr>{table.columns.map((c, i) => (
                <th key={c} className={cx('border-b border-slate-200 py-2 font-medium text-slate-500', i > 0 && 'text-right')}>{c}</th>
              ))}</tr></thead>
              <tbody>{table.rows.map((r, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">{r.map((v, j) => (
                  <td key={j} className={cx('py-1.5 text-slate-700', j > 0 && 'text-right')}>{typeof v === 'number' ? fmtNumber(v) : v}</td>
                ))}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className="size-2.5 rounded-sm" style={{ background: it.color }} aria-hidden />{it.label}
        </li>
      ))}
    </ul>
  );
}

/* ---------------- Tooltip ---------------- */
interface TipProps {
  active?: boolean;
  label?: string | number;
  payload?: readonly { name?: string | number; value?: unknown; color?: string; dataKey?: unknown; payload?: Record<string, unknown> }[];
}
function Tip({ active, payload, label, labelFormat, extra }: TipProps & { labelFormat?: (l: string) => string; extra?: (row: Record<string, unknown>) => ReactNode }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-36 rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
      <p className="mb-1 font-medium text-slate-900">{labelFormat ? labelFormat(String(label)) : label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: p.color }} />{p.name}</span>
          <span className="font-medium text-slate-900 tabular">{fmtNumber(Number(p.value))}</span>
        </p>
      ))}
      {extra && payload[0]?.payload && extra(payload[0].payload)}
    </div>
  );
}
const cursorFill = { fill: '#f1f5f9' };

/* ---------------- Chart forms ---------------- */
type Row = Record<string, unknown>;
export function AreaTrend({ data, x, y, name, xFormat, height = 240, extra }: {
  data: Row[]; x: string; y: string; name: string; xFormat: (v: string) => string; height?: number;
  extra?: (row: Record<string, unknown>) => ReactNode;
}) {
  const last = data.length - 1;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 20, right: 28, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey={x} tickFormatter={xFormat} tick={tick} tickLine={false} axisLine={{ stroke: C.axis }} interval="preserveStartEnd" minTickGap={16} />
        <YAxis tick={tick} tickLine={false} axisLine={false} width={44} tickFormatter={compact} allowDecimals={false} />
        <Tooltip cursor={{ stroke: C.axis }} content={(p) => <Tip {...(p as TipProps)} labelFormat={xFormat} extra={extra} />} />
        <Area type="monotone" dataKey={y} name={name} stroke={C.s1} strokeWidth={2} fill={C.s1} fillOpacity={0.1}
          dot={false} activeDot={{ r: 4, stroke: C.surface, strokeWidth: 2 }} isAnimationActive={false}>
          <LabelList dataKey={y} content={(props) => {
            const { x: lx, y: ly, index, value } = props as { x: number; y: number; index: number; value: number };
            if (index !== last) return null;
            return <text x={lx} y={ly - 10} textAnchor="end" fontSize={11} fontWeight={600} fill={C.ink1}>{fmtNumber(value)}</text>;
          }} />
        </Area>
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Columns({ data, x, series, xFormat, height = 240, maxBarSize = 24 }: {
  data: Row[]; x: string; series: { key: string; name: string; color: string }[];
  xFormat: (v: string) => string; height?: number; maxBarSize?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey={x} tickFormatter={xFormat} tick={tick} tickLine={false} axisLine={{ stroke: C.axis }} interval="preserveStartEnd" minTickGap={12} />
        <YAxis tick={tick} tickLine={false} axisLine={false} width={44} tickFormatter={compact} allowDecimals={false} />
        <Tooltip cursor={cursorFill} content={(p) => <Tip {...(p as TipProps)} labelFormat={xFormat} />} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={maxBarSize} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HBars({ data, label, value, name, height }: {
  data: Row[]; label: string; value: string; name: string; height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(180, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid horizontal={false} stroke={C.grid} />
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey={label} tick={tick} tickLine={false} axisLine={{ stroke: C.axis }} width={132} />
        <Tooltip cursor={cursorFill} content={(p) => <Tip {...(p as TipProps)} />} />
        <Bar dataKey={value} name={name} fill={C.s1} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          <LabelList dataKey={value} position="right" fontSize={11} fill={C.ink1} formatter={(v: unknown) => fmtNumber(Number(v))} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Single-series line on a fixed scale (e.g. a 1–5 rating). Gaps where a period has no data. */
export function ScaleLine({ data, x, y, name, xFormat, domain, height = 240, extra }: {
  data: Row[]; x: string; y: string; name: string; xFormat: (v: string) => string; domain: [number, number]; height?: number;
  extra?: (row: Record<string, unknown>) => ReactNode;
}) {
  const ticks = Array.from({ length: domain[1] - domain[0] + 1 }, (_, i) => domain[0] + i);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey={x} tickFormatter={xFormat} tick={tick} tickLine={false} axisLine={{ stroke: C.axis }} interval="preserveStartEnd" minTickGap={16} />
        <YAxis domain={domain} ticks={ticks} tick={tick} tickLine={false} axisLine={false} width={32} />
        <Tooltip cursor={{ stroke: C.axis }} content={(p) => {
          const tp = p as TipProps;
          if (!tp.active || !tp.payload?.length) return null;
          const row = tp.payload[0]?.payload ?? {};
          const v = row[y];
          return (
            <div className="min-w-36 rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
              <p className="mb-1 font-medium text-slate-900">{xFormat(String(tp.label))}</p>
              <p className="flex items-center justify-between gap-4 text-slate-600">
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: C.s1 }} />{name}</span>
                <span className="font-medium text-slate-900 tabular">{v == null ? 'No data' : Number(v).toFixed(2)}</span>
              </p>
              {extra?.(row)}
            </div>
          );
        }} />
        <Line type="monotone" dataKey={y} name={name} stroke={C.s1} strokeWidth={2} connectNulls={false} isAnimationActive={false}
          dot={{ r: 4, fill: C.s1, stroke: C.surface, strokeWidth: 2 }} activeDot={{ r: 5, stroke: C.surface, strokeWidth: 2 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
