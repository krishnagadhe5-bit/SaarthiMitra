// Role-based access control. This file is the single source of truth: the API
// enforces it on every route, and /api/auth/me sends the resolved permission
// list to the frontend only so it can hide controls the user cannot use.

export const PERMISSIONS = {
  'dashboard.view': 'View the dashboard overview',
  'users.view': 'View customers and their contact details',
  'users.manage': 'Activate / deactivate customer accounts',
  'users.block': 'Block / unblock customer accounts',
  'drivers.verify': 'Review, approve and reject truck drivers\' licences and truck documents',
  'mechanics.view': 'View mechanics',
  'mechanics.verify': 'Review, approve and reject mechanic applications',
  'mechanics.manage': 'Suspend and reactivate mechanics; import and edit surveyed garages',
  'categories.view': 'View service categories',
  'requests.view': 'View assistance requests',
  'requests.manage': 'Assign, reassign, update and cancel requests',
  'tracking.view': 'View the live tracking map',
  'support.view': 'View complaints and support tickets',
  'support.manage': 'Create, assign, annotate and resolve tickets',
  'reviews.view': 'View ratings and customer feedback',
  'reviews.moderate': 'Flag and unflag reviews',
  'notifications.send': 'Send service and general notifications',
  'notifications.emergency': 'Send emergency announcements',
  'audit.view': 'View audit logs',
  'staff.manage': 'Manage staff accounts and roles',
  'analytics.view': 'View analytics and reports',
  'finance.view': 'View transactions, revenue and payouts',
  'finance.manage': 'Record payments, refunds and settlements',
  'kb.view': 'Read the knowledge base',
  'kb.edit': 'Write and edit knowledge-base articles',
  'kb.approve': 'Approve, publish and archive knowledge-base articles',
  'settings.manage': 'Change platform settings and integration keys',
  'data.manage': 'Download the full Excel data export and permanently delete records',
};

export const PERMISSION_GROUPS = [
  ['Overview', ['dashboard.view', 'analytics.view']],
  ['Customers', ['users.view', 'users.manage', 'users.block', 'drivers.verify']],
  ['Mechanics', ['mechanics.view', 'mechanics.verify', 'mechanics.manage', 'categories.view']],
  ['Operations', ['requests.view', 'requests.manage', 'tracking.view']],
  ['Support & reviews', ['support.view', 'support.manage', 'reviews.view', 'reviews.moderate']],
  ['Communication', ['notifications.send', 'notifications.emergency']],
  ['Knowledge base', ['kb.view', 'kb.edit', 'kb.approve']],
  ['Finance', ['finance.view', 'finance.manage']],
  ['System', ['staff.manage', 'audit.view', 'settings.manage', 'data.manage']],
];

const ALL = Object.keys(PERMISSIONS);

export const ROLES = {
  super_admin: {
    label: 'Super Admin', description: 'Full access, including staff and role management.', permissions: ALL,
  },
  operations_manager: {
    label: 'Operations Manager', description: 'Runs day-to-day assistance operations and live tracking.',
    permissions: ['dashboard.view', 'requests.view', 'requests.manage', 'tracking.view', 'mechanics.view', 'users.view',
      'users.block', 'drivers.verify', 'categories.view', 'analytics.view', 'support.view', 'reviews.view',
      'notifications.send', 'notifications.emergency', 'kb.view', 'kb.edit', 'kb.approve'],
  },
  mechanic_manager: {
    label: 'Mechanic Manager', description: 'Onboards, verifies and manages mechanics and service quality.',
    permissions: ['dashboard.view', 'mechanics.view', 'mechanics.verify', 'mechanics.manage', 'categories.view',
      'requests.view', 'tracking.view', 'reviews.view', 'reviews.moderate', 'kb.view', 'kb.edit'],
  },
  support_executive: {
    label: 'Customer Support Executive', description: 'Handles customers, complaints and support tickets.',
    permissions: ['dashboard.view', 'users.view', 'users.manage', 'drivers.verify', 'requests.view', 'mechanics.view',
      'support.view', 'support.manage', 'reviews.view', 'notifications.send', 'kb.view', 'kb.edit'],
  },
  finance_manager: {
    label: 'Finance Manager', description: 'Transactions and financial reports.',
    permissions: ['dashboard.view', 'finance.view', 'finance.manage', 'analytics.view'],
  },
  analyst: {
    label: 'Analyst', description: 'Read-only, aggregate analytics. No personal data.',
    permissions: ['dashboard.view', 'analytics.view'],
  },
};

export const isRole = (r) => typeof r === 'string' && Object.hasOwn(ROLES, r);
export const permissionsFor = (role) => (isRole(role) ? ROLES[role].permissions : []);
export const can = (role, perm) => permissionsFor(role).includes(perm);
