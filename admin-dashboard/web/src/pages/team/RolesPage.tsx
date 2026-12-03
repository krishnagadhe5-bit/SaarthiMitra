import { Check, Minus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import type { RolesResponse } from '../../lib/types';
import { Card, CardHeader } from '../../components/ui/primitives';
import { PageHeader } from '../../components/ui/Layout';
import { ErrorState, PageLoading } from '../../components/ui/States';

export default function RolesPage() {
  const { data, error, reload } = useApi<RolesResponse>('/staff/roles');
  if (error) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <PageLoading />;

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Team Management' }, { label: 'Roles & Permissions' }]} title="Roles & permissions"
        description="This is the matrix the API enforces on every request. Hiding a button in the dashboard is never the only protection." />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.roles.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium text-slate-900">{r.label}</p>
              <span className="text-xs text-slate-500 tabular">{r.activeStaff} active</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">{r.description}</p>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Permission matrix" description="Roles are fixed in this release; changing them requires a code change and review." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Permissions by role</caption>
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50/70">
                <th scope="col" className="sticky left-0 bg-slate-50 px-5 py-2.5 text-left text-xs font-medium text-slate-500">Permission</th>
                {data.roles.map((r) => <th key={r.id} scope="col" className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 whitespace-nowrap">{r.label}</th>)}
              </tr>
            </thead>
            {data.groups.map(([group, perms]) => (
              <tbody key={group} className="divide-y divide-slate-100">
                <tr><th colSpan={data.roles.length + 1} scope="colgroup" className="bg-white px-5 pb-1.5 pt-4 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">{group}</th></tr>
                {perms.map((p) => (
                  <tr key={p}>
                    <th scope="row" className="sticky left-0 bg-white px-5 py-2 text-left font-normal">
                      <span className="block text-slate-800">{data.permissions[p]}</span>
                      <code className="text-[11px] text-slate-400">{p}</code>
                    </th>
                    {data.roles.map((r) => {
                      const has = r.permissions.includes(p);
                      return (
                        <td key={r.id} className="px-3 py-2 text-center">
                          {has ? <Check className="mx-auto size-4 text-emerald-600" aria-label="Allowed" /> : <Minus className="mx-auto size-4 text-slate-300" aria-label="Not allowed" />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </Card>
    </>
  );
}
