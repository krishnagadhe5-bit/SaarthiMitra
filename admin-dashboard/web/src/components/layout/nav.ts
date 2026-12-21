import {
  LayoutDashboard, Users, IdCard, Wrench, ShieldCheck, Tags, ClipboardList, Activity, CheckCircle2, XCircle, Map, MessageSquareWarning,
  LifeBuoy, Star, MessageSquareText, Bot, BookOpen, Receipt, IndianRupee, Wallet, FileBarChart, Gauge, UserCog, KeyRound,
  Bell, History, Settings, Shield, ScrollText, Database, MapPinned, type LucideIcon,
} from 'lucide-react';
import type { Permission } from '../../lib/types';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Visible when the staff member has ANY of these permissions. */
  anyOf: Permission[];
  /** Phase in which the module is delivered (shown as a tag for modules not built yet). */
  phase: 1 | 2 | 3;
  match?: (path: string) => boolean;
}
export interface NavSection { title: string; items: NavItem[] }

export const NAV: NavSection[] = [
  { title: 'Overview', items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, anyOf: ['dashboard.view'], phase: 1, match: (p) => p === '/' }] },
  {
    title: 'User Management', items: [
      { label: 'All Users', to: '/users', icon: Users, anyOf: ['users.view'], phase: 1, match: (p) => p.startsWith('/users') },
      { label: 'Driver Verification', to: '/drivers/verification', icon: IdCard, anyOf: ['users.view'], phase: 1, match: (p) => p.startsWith('/drivers/verification') },
    ],
  },
  {
    title: 'Mechanic Management', items: [
      { label: 'All Mechanics', to: '/mechanics', icon: Wrench, anyOf: ['mechanics.view'], phase: 1, match: (p) => p === '/mechanics' || /^\/mechanics\/\d+/.test(p) },
      { label: 'Verification', to: '/mechanics/verification', icon: ShieldCheck, anyOf: ['mechanics.view'], phase: 1 },
      { label: 'Service Categories', to: '/service-categories', icon: Tags, anyOf: ['categories.view'], phase: 1 },
      { label: 'Surveyed Garages', to: '/garages', icon: MapPinned, anyOf: ['mechanics.view'], phase: 1 },
    ],
  },
  {
    title: 'Operations', items: [
      { label: 'All Requests', to: '/requests', icon: ClipboardList, anyOf: ['requests.view'], phase: 1, match: (p) => p === '/requests' || p.startsWith('/requests/SM-') },
      { label: 'Active Requests', to: '/requests/active', icon: Activity, anyOf: ['requests.view'], phase: 1 },
      { label: 'Completed Requests', to: '/requests/completed', icon: CheckCircle2, anyOf: ['requests.view'], phase: 1 },
      { label: 'Cancelled Requests', to: '/requests/cancelled', icon: XCircle, anyOf: ['requests.view'], phase: 1 },
    ],
  },
  { title: 'Live Tracking', items: [{ label: 'Tracking Map', to: '/tracking', icon: Map, anyOf: ['tracking.view'], phase: 2 }] },
  {
    title: 'Customer Support', items: [
      { label: 'Complaints', to: '/support/complaints', icon: MessageSquareWarning, anyOf: ['support.view'], phase: 2, match: (p) => p.startsWith('/support/complaints') },
      { label: 'Support Tickets', to: '/support/tickets', icon: LifeBuoy, anyOf: ['support.view'], phase: 2, match: (p) => p.startsWith('/support/tickets') },
    ],
  },
  {
    title: 'Reviews', items: [
      { label: 'Ratings', to: '/reviews/ratings', icon: Star, anyOf: ['reviews.view'], phase: 2 },
      { label: 'Customer Feedback', to: '/reviews/feedback', icon: MessageSquareText, anyOf: ['reviews.view'], phase: 2 },
    ],
  },
  {
    title: 'AI Management', items: [
      { label: 'AI Analytics', to: '/ai/analytics', icon: Bot, anyOf: ['analytics.view'], phase: 3 },
      { label: 'Knowledge Base', to: '/ai/knowledge-base', icon: BookOpen, anyOf: ['kb.view'], phase: 3, match: (p) => p.startsWith('/ai/knowledge-base') },
    ],
  },
  {
    title: 'Finance', items: [
      { label: 'Transactions', to: '/finance/transactions', icon: Receipt, anyOf: ['finance.view'], phase: 3, match: (p) => p.startsWith('/finance/transactions') },
      { label: 'Revenue', to: '/finance/revenue', icon: IndianRupee, anyOf: ['finance.view'], phase: 3 },
      { label: 'Payouts', to: '/finance/payouts', icon: Wallet, anyOf: ['finance.view'], phase: 3, match: (p) => p.startsWith('/finance/payouts') },
    ],
  },
  {
    title: 'Analytics', items: [
      { label: 'Reports', to: '/analytics/reports', icon: FileBarChart, anyOf: ['analytics.view'], phase: 3 },
      { label: 'Performance', to: '/analytics/performance', icon: Gauge, anyOf: ['analytics.view'], phase: 3 },
    ],
  },
  {
    title: 'Team Management', items: [
      { label: 'Staff', to: '/team/staff', icon: UserCog, anyOf: ['staff.manage'], phase: 2, match: (p) => p.startsWith('/team/staff') },
      { label: 'Roles & Permissions', to: '/team/roles', icon: KeyRound, anyOf: ['staff.manage'], phase: 2 },
    ],
  },
  {
    title: 'Communication', items: [
      { label: 'Notifications', to: '/notifications', icon: Bell, anyOf: ['notifications.send'], phase: 2, match: (p) => p === '/notifications' },
      { label: 'Notification History', to: '/notifications/history', icon: History, anyOf: ['notifications.send'], phase: 2, match: (p) => p.startsWith('/notifications/') },
    ],
  },
  {
    title: 'System', items: [
      { label: 'Settings', to: '/settings', icon: Settings, anyOf: ['dashboard.view'], phase: 3 },
      { label: 'Security', to: '/security', icon: Shield, anyOf: ['dashboard.view'], phase: 3 },
      { label: 'Audit Logs', to: '/audit-logs', icon: ScrollText, anyOf: ['audit.view'], phase: 3 },
      { label: 'Data Export & Delete', to: '/data', icon: Database, anyOf: ['data.manage'], phase: 3 },
    ],
  },
];

/** Phases delivered so far. Items from later phases route to the "not built yet" page. */
export const BUILT_PHASE = 3;
