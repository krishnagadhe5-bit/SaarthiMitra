import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { FlaskConical, Loader2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { MobileSidebar, Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { ForcedPasswordChange } from '../../pages/auth/ChangePasswordPage';
import { fmtNumber } from '../../lib/format';
import type { Permission } from '../../lib/types';
import { EmptyState } from '../ui/States';
import { Lock } from 'lucide-react';

function DemoBanner() {
  const { meta } = useAuth();
  if (!meta?.demoData.active) return null;
  const d = meta.demoData;
  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 sm:px-6" role="note">
      <div className="flex items-start gap-2">
        <FlaskConical className="mt-px size-3.5 shrink-0" aria-hidden />
        <p>
          <span className="font-semibold">Demo data.</span>{' '}
          The {fmtNumber(d.users)} customers, {fmtNumber(d.mechanics)} mechanics and {fmtNumber(d.requests)} requests shown are generated for demonstration and are
          not real SaarthiMitra activity. Requests, drivers and mechanics from the apps are real and are shown alongside them.
        </p>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { status, signedOut, staff } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy="true">
        <Loader2 className="size-6 animate-spin text-slate-400" aria-label="Loading" />
      </div>
    );
  }
  if (status === 'anonymous') {
    if (signedOut) return <Navigate to="/login" replace />;
    const next = location.pathname + location.search;
    return <Navigate to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />;
  }

  // A temporary password must be replaced before anything else. The API enforces
  // the same rule (403 password_change_required) on every other endpoint.
  if (staff?.mustChangePassword) return <ForcedPasswordChange />;

  return (
    <div className="min-h-screen">
      <Sidebar />
      <MobileSidebar open={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="lg:pl-64">
        <Topbar onMenu={() => setMobileOpen(true)} />
        <DemoBanner />
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in" key={location.pathname}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** Route-level guard. The API enforces the same permissions; this just avoids dead-end screens. */
export function RequirePermission({ anyOf, children }: { anyOf: Permission[]; children: React.ReactNode }) {
  const { staff } = useAuth();
  if (!staff || !anyOf.some((p) => staff.permissions.includes(p))) {
    return (
      <div className="rounded-xl bg-white ring-1 ring-slate-200">
        <EmptyState icon={<Lock className="size-5" />} title="You don't have access to this page"
          description={`Your role (${staff?.roleLabel ?? 'unknown'}) doesn't include this module. Ask a Super Admin if you need access.`} />
      </div>
    );
  }
  return <>{children}</>;
}
