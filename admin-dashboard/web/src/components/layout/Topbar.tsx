import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ClipboardList, KeyRound, LogOut, Menu, Search, Users, Wrench } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Avatar, cx } from '../ui/primitives';
import { useToast } from '../ui/Toast';

/** Search launcher: routes the query to the list the staff member can access. */
function QuickSearch() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  const term = q.trim();
  const options = [
    can('requests.view') && /^sm-r-\d{1,6}$/i.test(term) && { label: `Open request ${term.toUpperCase()}`, to: `/requests/${term.toUpperCase()}`, icon: ClipboardList },
    can('requests.view') && { label: `Search requests for “${term}”`, to: `/requests?q=${encodeURIComponent(term)}`, icon: ClipboardList },
    can('users.view') && { label: `Search customers for “${term}”`, to: `/users?q=${encodeURIComponent(term)}`, icon: Users },
    can('mechanics.view') && { label: `Search mechanics for “${term}”`, to: `/mechanics?q=${encodeURIComponent(term)}`, icon: Wrench },
  ].filter(Boolean) as { label: string; to: string; icon: typeof Users }[];

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select')) {
        e.preventDefault();
        boxRef.current?.querySelector('input')?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);

  if (!options.length && !can('requests.view') && !can('users.view') && !can('mechanics.view')) return <div className="flex-1" />;

  const go = (to: string) => { navigate(to); setOpen(false); setQ(''); };
  const show = open && term.length > 0 && options.length > 0;

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setIdx(0); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => (i + 1) % options.length); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => (i - 1 + options.length) % options.length); }
          if (e.key === 'Enter') { e.preventDefault(); go(options[idx]!.to); }
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Search requests, customers, mechanics…" aria-label="Quick search" role="combobox" aria-expanded={show} aria-controls="quick-search-list"
        className="h-9 w-full rounded-lg bg-slate-100/80 pl-9 pr-10 text-sm placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent-500" />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[10px] font-medium text-slate-400 sm:block">/</kbd>
      {show && (
        <ul id="quick-search-list" role="listbox" className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200 animate-fade-in">
          {options.map((o, i) => {
            const Icon = o.icon;
            return (
              <li key={o.to} role="option" aria-selected={i === idx}>
                <button onMouseEnter={() => setIdx(i)} onClick={() => go(o.to)}
                  className={cx('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm', i === idx ? 'bg-slate-100 text-slate-900' : 'text-slate-600')}>
                  <Icon className="size-4 text-slate-400" />{o.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function UserMenu() {
  const { staff, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  if (!staff) return null;

  const signOut = async () => {
    setBusy(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      toast.error('Sign-out failed', 'Please try again.');
    } finally { setBusy(false); }
  };

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 hover:bg-slate-100">
        <Avatar name={staff.name} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-[13px] font-medium text-slate-900">{staff.name}</span>
          <span className="block text-[11px] text-slate-500">{staff.roleLabel}</span>
        </span>
        <ChevronDown className="size-3.5 text-slate-400" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-slate-200 animate-fade-in">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-medium text-slate-900">{staff.name}</p>
            <p className="truncate text-xs text-slate-500">{staff.email}</p>
            <p className="mt-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">{staff.roleLabel}</p>
          </div>
          <button role="menuitem" onClick={() => { setOpen(false); navigate('/account/password'); }}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
            <KeyRound className="size-4 text-slate-400" /> Change password
          </button>
          <button role="menuitem" onClick={signOut} disabled={busy}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <LogOut className="size-4 text-slate-400" /> {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}

export function Topbar({ onMenu }: { onMenu: () => void }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
      <button onClick={onMenu} className="-ml-1 rounded-md p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Open navigation">
        <Menu className="size-5" />
      </button>
      <QuickSearch />
      <div className="ml-auto"><UserMenu /></div>
    </header>
  );
}
