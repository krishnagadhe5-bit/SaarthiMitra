import type { ReactNode } from 'react';
import { KeyRound, ScrollText, ShieldCheck } from 'lucide-react';
import logo from '../../assets/logo.png';

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:flex">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '22px 22px' }} aria-hidden />
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white"><img src={logo} alt="" className="size-8" /></span>
          <div className="leading-tight">
            <p className="font-semibold">SaarthiMitra</p>
            <p className="text-xs text-slate-400">Admin Console</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">Driving Safety.<br />Delivering Trust.</h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            The internal console for the SaarthiMitra operations team: customers, mechanics, verification and roadside assistance in one place.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li className="flex items-center gap-3"><ShieldCheck className="size-4 text-slate-400" /> Staff-only access with secure sessions</li>
            <li className="flex items-center gap-3"><KeyRound className="size-4 text-slate-400" /> Role-based permissions enforced by the server</li>
            <li className="flex items-center gap-3"><ScrollText className="size-4 text-slate-400" /> Every administrative action is audit-logged</li>
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Authorised SaarthiMitra personnel only.</p>
      </aside>
      <main className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <img src={logo} alt="" className="size-9" />
            <div className="leading-tight"><p className="font-semibold">SaarthiMitra</p><p className="text-xs text-slate-500">Admin Console</p></div>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
