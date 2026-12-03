import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton, cx } from './primitives';

/** Headline number tile. `value` undefined = loading. */
export function StatTile({ label, value, hint, icon, to, tone }: {
  label: string; value?: ReactNode; hint?: ReactNode; icon?: ReactNode; to?: string; tone?: 'warn' | 'bad';
}) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {icon && <span className={cx(tone === 'bad' ? 'text-red-500' : tone === 'warn' ? 'text-amber-500' : 'text-slate-400')} aria-hidden>{icon}</span>}
      </div>
      {value === undefined ? <Skeleton className="mt-3 h-7 w-20" /> : (
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular">{value}</p>
      )}
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </>
  );
  const cls = 'block rounded-xl bg-white p-4 ring-1 ring-slate-200/80 shadow-xs';
  return to ? <Link to={to} className={cx(cls, 'transition-shadow hover:shadow-md hover:ring-slate-300')}>{body}</Link> : <div className={cls}>{body}</div>;
}
