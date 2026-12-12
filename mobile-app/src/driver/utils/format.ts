import { colors } from '../constants/theme';

export function uid() {
  const rnd = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rnd()}-${rnd()}`;
}

export function formatDateTime(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso?: string | null) {
  if (!iso) return '';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export const formatMoney = (amount?: number | null, currency = 'INR') =>
  amount == null ? '—' : `${currency === 'INR' ? '₹' : `${currency} `}${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const formatKm = (km?: number | null) => (km == null ? '—' : km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

export const humanize = (s?: string | null) =>
  s ? s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—';

export type Tone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

const SUCCESS = ['SERVICE_COMPLETED', 'VERIFIED', 'DEMO_PAID', 'PAID', 'SUCCESS', 'AVAILABLE', 'SELECTED', 'MECHANIC_ARRIVED', 'REQUEST_CONFIRMED', 'FITTING_ASSIGNED'];
const DANGER = ['CANCELLED', 'REJECTED', 'NO_MECHANIC_AVAILABLE', 'NO_SHOP_AVAILABLE', 'EXPIRED', 'FAILED', 'NO_STOCK', 'NOT_SENT'];
const INFO = ['MECHANIC_ACCEPTED', 'MECHANIC_ON_THE_WAY', 'SERVICE_IN_PROGRESS'];

export function toneOf(status?: string | null): Tone {
  if (!status) return 'neutral';
  if (SUCCESS.includes(status)) return 'success';
  if (DANGER.includes(status)) return 'danger';
  if (INFO.includes(status)) return 'info';
  if (['NOT_SUBMITTED', 'NOT_APPLICABLE', 'NOT_VERIFIED', 'NOT_SELECTED'].includes(status)) return 'neutral';
  return 'warning'; // pending / waiting states are amber
}

export const toneColors: Record<Tone, { fg: string; bg: string }> = {
  danger: { fg: colors.dangerDark, bg: colors.dangerSoft },
  warning: { fg: colors.warningText, bg: colors.warningSoft },
  success: { fg: colors.success, bg: colors.successSoft },
  info: { fg: colors.primary, bg: colors.infoSoft },
  neutral: { fg: colors.textMuted, bg: colors.neutralSoft },
};

export const requestTypeLabel = (t: string) => (t === 'BREAKDOWN' ? 'Breakdown SOS' : t === 'TYRE' ? 'Tyre Burst' : 'Mechanic Request');

export const KYC_LABEL: Record<string, string> = {
  NOT_SUBMITTED: 'Not Submitted',
  PENDING_VERIFICATION: 'Pending Verification',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
  RESUBMISSION_REQUIRED: 'Resubmission Required',
  UPLOADED: 'Uploaded',
};

export const PAYMENT_LABEL: Record<string, string> = {
  NOT_APPLICABLE: 'No payment due',
  PENDING: 'Payment pending',
  DEMO_PAID: 'Paid (DEMO – no real money)',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  REFUNDED: 'Refunded',
};

export const isValidIndianMobile = (s: string) => /^[6-9]\d{9}$/.test(s);
export const isValidRegNo = (s: string) => /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/.test(s.toUpperCase().replace(/[\s-]/g, ''));
export const isValidEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const isValidDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s).getTime());
