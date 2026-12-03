import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, cx } from './primitives';
import { fmtNumber } from '../../lib/format';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide below this breakpoint to keep tables readable on small screens. */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
}

const hide = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  rowHref?: (row: T) => string;
  dim?: boolean;
  caption?: string;
}

export function DataTable<T>({ columns, rows, rowKey, rowHref, dim, caption }: Props<T>) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className={cx('w-full text-left text-sm transition-opacity', dim && 'opacity-60')}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-y border-slate-200 bg-slate-50/70">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-4 py-2.5 text-xs font-medium text-slate-500 first:pl-5 last:pr-5 whitespace-nowrap', c.hideBelow && hide[c.hideBelow], c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const href = rowHref?.(row);
            return (
              <tr key={rowKey(row)}
                className={cx('group', href && 'cursor-pointer hover:bg-slate-50')}
                onClick={href ? (e) => {
                  if ((e.target as HTMLElement).closest('a,button')) return;
                  if (e.metaKey || e.ctrlKey) window.open(href, '_blank');
                  else navigate(href);
                } : undefined}>
                {columns.map((c, i) => (
                  <td key={c.key} className={cx('px-4 py-3 align-middle first:pl-5 last:pr-5', c.hideBelow && hide[c.hideBelow], c.className)}>
                    {i === 0 && href
                      ? <a href={href} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate(href); } }} className="focus:outline-none">{c.cell(row)}</a>
                      : c.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
      <p className="text-xs text-slate-500 tabular">
        Showing <span className="font-medium text-slate-700">{fmtNumber(from)}–{fmtNumber(to)}</span> of <span className="font-medium text-slate-700">{fmtNumber(total)}</span>
      </p>
      <div className="flex items-center gap-2">
        <span className="hidden text-xs text-slate-500 sm:inline tabular">Page {page} of {pages}</span>
        <Button size="sm" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page" icon={<ChevronLeft className="size-3.5" />} />
        <Button size="sm" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page" icon={<ChevronRight className="size-3.5" />} />
      </div>
    </div>
  );
}
