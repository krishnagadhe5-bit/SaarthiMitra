import { Download } from 'lucide-react';
import { Input, cx } from './primitives';

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const today = () => ymd(Date.now());
export const daysAgo = (n: number) => ymd(Date.now() - n * DAY);

/** From/To date inputs with quick presets. Empty values mean "server default". */
export function DateRange({ from, to, defaultDays, onChange }: {
  from: string; to: string; defaultDays: number; onChange: (v: { from: string; to: string }) => void;
}) {
  const presets = [7, 30, 90, 365];
  const effFrom = from || daysAgo(defaultDays - 1);
  const effTo = to || today();
  const active = (d: number) => effTo === today() && effFrom === daysAgo(d - 1);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-lg ring-1 ring-inset ring-slate-300" role="group" aria-label="Quick ranges">
        {presets.map((d) => (
          <button key={d} type="button" onClick={() => onChange({ from: d === defaultDays ? '' : daysAgo(d - 1), to: '' })}
            className={cx('h-9 px-2.5 text-xs font-medium first:rounded-l-lg last:rounded-r-lg', active(d) ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50')}>
            {d === 365 ? '1y' : `${d}d`}
          </button>
        ))}
      </div>
      <div className="w-[9.5rem]"><Input type="date" aria-label="From date" value={effFrom} max={effTo} onChange={(e) => e.target.value && onChange({ from: e.target.value, to })} /></div>
      <span className="text-xs text-slate-400">to</span>
      <div className="w-[9.5rem]"><Input type="date" aria-label="To date" value={effTo} min={effFrom} max={today()} onChange={(e) => e.target.value && onChange({ from: from || effFrom, to: e.target.value })} /></div>
    </div>
  );
}

/** CSV download. Same-origin GET: the session cookie is sent and no CSRF header is needed for reads. */
export function DownloadLink({ href, children, disabled }: { href: string; children: React.ReactNode; disabled?: boolean }) {
  const cls = 'inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 shadow-xs hover:bg-slate-50';
  if (disabled) return <span className={cx(cls, 'pointer-events-none opacity-50')}><Download className="size-4" />{children}</span>;
  return <a href={`/api${href}`} download className={cls}><Download className="size-4" />{children}</a>;
}
