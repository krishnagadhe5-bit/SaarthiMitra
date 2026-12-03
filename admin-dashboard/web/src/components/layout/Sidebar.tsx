import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { BUILT_PHASE, NAV, type NavItem } from './nav';
import { cx } from '../ui/primitives';
import logo from '../../assets/logo.png';

function isActive(item: NavItem, path: string) {
  return item.match ? item.match(path) : path === item.to;
}

export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <img src={logo} alt="" className="size-8" />
      <div className="leading-tight">
        <p className="text-sm font-semibold text-slate-900">SaarthiMitra</p>
        <p className="text-[11px] font-medium text-slate-500">Admin Console</p>
      </div>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { staff } = useAuth();
  const { pathname } = useLocation();
  const perms = new Set(staff?.permissions ?? []);
  const sections = NAV
    .map((s) => ({ ...s, items: s.items.filter((i) => i.anyOf.some((p) => perms.has(p))) }))
    .filter((s) => s.items.length);

  return (
    <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {sections.map((s) => (
        <div key={s.title}>
          <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{s.title}</p>
          <ul className="space-y-0.5">
            {s.items.map((item) => {
              const active = isActive(item, pathname);
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <Link to={item.to} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                    className={cx('group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                      active ? 'bg-slate-900 text-white' : item.phase > BUILT_PHASE ? 'text-slate-400 hover:bg-slate-100 hover:text-slate-600' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                    <Icon className={cx('size-4 shrink-0', active ? 'text-white' : item.phase > BUILT_PHASE ? 'text-slate-300' : 'text-slate-400 group-hover:text-slate-600')} aria-hidden />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.phase > BUILT_PHASE && (
                      <span className={cx('rounded px-1 text-[10px] font-semibold', active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-400')}
                        title={`Planned for Phase ${item.phase}`}>P{item.phase}</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
      <div className="flex h-16 items-center border-b border-slate-100 px-5"><Brand /></div>
      <NavList />
      <div className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400">Driving Safety. Delivering Trust.</div>
    </aside>
  );
}

export function MobileSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-slate-900/40 animate-fade-in" onClick={onClose} aria-hidden />
      <aside className="relative flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl animate-slide-in-left">
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <Brand />
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close navigation"><X className="size-4" /></button>
        </div>
        <NavList onNavigate={onClose} />
      </aside>
    </div>
  );
}
