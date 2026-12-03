import { Star } from 'lucide-react';

export function Stars({ value, size = 'size-3.5' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${size} ${i <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200'}`} aria-hidden />
      ))}
    </span>
  );
}

export function RatingInline({ avg, count }: { avg: number | null; count: number }) {
  if (!count || avg == null) return <span className="text-xs text-slate-400">No ratings</span>;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-slate-700 tabular">
      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
      {avg.toFixed(1)} <span className="text-xs text-slate-400">({count})</span>
    </span>
  );
}
