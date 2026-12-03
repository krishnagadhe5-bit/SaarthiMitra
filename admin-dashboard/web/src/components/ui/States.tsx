import type { ReactNode } from 'react';
import { AlertCircle, Inbox, Lock, RefreshCw } from 'lucide-react';
import { Button, Skeleton } from './primitives';
import type { ApiError } from '../../lib/api';

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        {icon ?? <Inbox className="size-5" />}
      </div>
      <p className="text-sm font-medium text-slate-900">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact }: { error: ApiError | Error; onRetry?: () => void; compact?: boolean }) {
  const forbidden = 'status' in error && error.status === 403;
  return (
    <div className={`flex flex-col items-center justify-center px-6 text-center ${compact ? 'py-6' : 'py-12'}`} role="alert">
      <div className={`mb-3 flex size-10 items-center justify-center rounded-full ${forbidden ? 'bg-slate-100 text-slate-500' : 'bg-red-50 text-red-600'}`}>
        {forbidden ? <Lock className="size-5" /> : <AlertCircle className="size-5" />}
      </div>
      <p className="text-sm font-medium text-slate-900">{forbidden ? 'Access restricted' : 'Could not load this data'}</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{error.message}</p>
      {onRetry && !forbidden && (
        <Button size="sm" className="mt-4" onClick={onRetry} icon={<RefreshCw className="size-3.5" />}>Try again</Button>
      )}
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-slate-100" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-5 py-3.5">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className={`h-4 ${c === 0 ? 'w-40' : 'flex-1'}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function PageLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" />
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}
