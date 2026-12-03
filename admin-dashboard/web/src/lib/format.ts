const nf = new Intl.NumberFormat('en-IN');
export const fmtNumber = (n: number | null | undefined) => (n == null ? '—' : nf.format(n));

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

export const fmtDate = (iso?: string | null) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const fmtDateTime = (iso?: string | null) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');
export const fmtTime = (iso?: string | null) => (iso ? timeFmt.format(new Date(iso)) : '—');

export function fmtRelative(iso?: string | null) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d > 1 ? 's' : ''} ago`;
  return fmtDate(iso);
}

export function fmtDuration(fromIso: string, toIso?: string | null) {
  const ms = (toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime();
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hr ${m % 60} min`;
  return `${Math.floor(h / 24)} days`;
}

const monthFmt = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const monthYearFmt = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' });
export const fmtMonth = (ym: string) => monthFmt.format(new Date(`${ym}-01T00:00:00Z`));
export const fmtMonthYear = (ym: string) => monthYearFmt.format(new Date(`${ym}-01T00:00:00Z`));
const dayFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
export const fmtDay = (ymd: string) => dayFmt.format(new Date(`${ymd}T00:00:00Z`));

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
/** Amounts are stored in paise. */
export const fmtINR = (paise: number | null | undefined) => (paise == null ? '—' : inr.format(paise / 100));
export const fmtINRShort = (paise: number | null | undefined) => (paise == null ? '—' : inr0.format(Math.round(paise / 100)));
export const fmtMinutes = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
export const fmtPct = (p: number | null | undefined) => (p == null ? '—' : `${p}%`);

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', accepted: 'Accepted', mechanic_assigned: 'Mechanic Assigned', on_the_way: 'On the Way',
  arrived: 'Arrived', in_progress: 'Service in Progress', completed: 'Completed', cancelled: 'Cancelled',
};
export const VERIFICATION_LABEL: Record<string, string> = {
  pending: 'Pending', under_review: 'Under Review', verified: 'Verified', rejected: 'Rejected', suspended: 'Suspended',
};
export const DOC_LABEL: Record<string, string> = {
  id_proof: 'Identity proof', driving_license: 'Driving license', workshop_photo: 'Workshop photo', certification: 'Trade certification',
};

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
