export type Permission =
  | 'dashboard.view' | 'users.view' | 'users.manage' | 'users.block' | 'drivers.verify'
  | 'mechanics.view' | 'mechanics.verify' | 'mechanics.manage' | 'categories.view'
  | 'requests.view' | 'requests.manage' | 'audit.view' | 'staff.manage' | 'analytics.view' | 'finance.view'
  | 'tracking.view' | 'support.view' | 'support.manage' | 'reviews.view' | 'reviews.moderate'
  | 'notifications.send' | 'notifications.emergency'
  | 'finance.manage' | 'kb.view' | 'kb.edit' | 'kb.approve' | 'settings.manage' | 'data.manage';

export interface Staff {
  id: number;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  permissions: Permission[];
  mustChangePassword: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  filters?: { cities: string[] };
}

export interface Category { id: string; name: string; is_emergency: number | boolean }

export interface Meta {
  demoData: { active: boolean; users: number; mechanics: number; requests: number };
  categories: Category[];
  integrations: { customerAppSync: boolean; emailProvider: boolean; pushProvider: boolean; liveLocationFeed: boolean; paymentGateway: boolean; aiAssistant: boolean };
}

export type RequestStatus =
  | 'pending' | 'accepted' | 'mechanic_assigned' | 'on_the_way' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';
export type VerificationStatus = 'pending' | 'under_review' | 'verified' | 'rejected' | 'suspended';
export type Priority = 'normal' | 'high' | 'emergency';

export interface UserRow {
  id: number; name: string; email: string | null; phone: string; city: string | null; vehicle_type: string | null;
  status: 'active' | 'inactive'; blocked: boolean; registered_at: string; last_active_at: string | null;
  is_demo: number; request_count: number;
}

export interface UserDetail {
  user: UserRow & { vehicle_number: string | null; vehicle_model: string | null; block_reason: string | null };
  stats: { total: number; completed: number; cancelled: number; active: number };
  requests: {
    id: string; status: RequestStatus; priority: Priority; created_at: string; completed_at: string | null;
    city: string | null; vehicle_number: string | null; category: string; mechanic_name: string | null; mechanic_id: number | null;
  }[];
  reviews: { id: number; rating: number; comment: string | null; created_at: string; request_id: string; mechanic_name: string }[];
}

export interface MechanicRow {
  id: number; name: string; business_name: string | null; phone: string; email: string | null; city: string; area: string | null;
  verification_status: VerificationStatus; availability: 'online' | 'offline'; applied_at: string; verified_at: string | null;
  experience_years: number | null; is_demo: number; rating_avg: number | null; rating_count: number;
  completed_jobs: number; active_jobs: number; document_count: number; categories: { id: string; name: string }[];
}

export interface PendingProfileChange {
  name?: string; business_name?: string | null; city?: string; id_type?: string; id_name?: string; at: string | null;
}

export interface MechanicDetail {
  /** Name, garage, city or ID changed in the app after approval, waiting for staff. */
  pendingChange: PendingProfileChange | null;
  mechanic: Omit<MechanicRow, 'categories' | 'rating_avg' | 'rating_count' | 'completed_jobs' | 'active_jobs' | 'document_count'> & {
    service_radius_km: number; lat: number | null; lng: number | null; status_reason: string | null;
    location_sharing: boolean; location_updated_at: string | null;
  };
  categories: { id: string; name: string }[];
  documents: { id: number; doc_type: string; file_name: string; mime_type: string | null; uploaded_at: string; has_file: boolean }[];
  history: { id: number; from_status: VerificationStatus | null; to_status: VerificationStatus; reason: string | null; created_at: string; staff_name: string | null }[];
  reviews: { id: number; rating: number; comment: string | null; created_at: string; request_id: string | null; flagged: number; customer_name: string | null }[];
  rating: { avg: number | null; count: number; distribution: { stars: number; count: number }[] };
  stats: { total: number; completed: number; cancelled: number; active: number };
  requests: { id: string; status: RequestStatus; created_at: string; completed_at: string | null; city: string | null; category: string }[];
  requiredDocuments: string[];
}

export interface RequestRow {
  id: string; status: RequestStatus; priority: Priority; created_at: string; updated_at: string;
  completed_at: string | null; cancelled_at: string | null; city: string | null; address: string | null;
  vehicle_type: string | null; vehicle_number: string | null; vehicle_model: string | null; is_demo: number;
  category_id: string; category: string; user_id: number; customer_name: string;
  mechanic_id: number | null; mechanic_name: string | null;
  /** No mechanic after the alert time (server constant UNASSIGNED_ALERT_MINUTES). */
  waiting_long?: boolean;
}

export interface RequestDetail {
  request: RequestRow & {
    user_id: number; description: string | null; lat: number | null; lng: number | null;
    cancel_reason: string | null; cancelled_by: string | null;
  };
  category: { id: string; name: string; is_emergency: number };
  customer: { id: number; name: string; phone: string; email: string | null; city: string | null; status: string; blocked: boolean; contact_masked: boolean };
  mechanic: null | {
    id: number; name: string; phone: string; business_name: string | null; city: string; area: string | null;
    availability: string; verification_status: VerificationStatus; location_sharing: boolean;
    /** Present only when the mechanic shares location. Never the registered base. */
    live: { fresh: boolean; updated_at: string; distance_km: number | null } | null;
  };
  events: { id: number; status: RequestStatus; note: string | null; actor_type: string; actor_name: string | null; created_at: string }[];
  review: { id: number; rating: number; comment: string | null; created_at: string; flagged: number } | null;
  photos: { id: string; kind: 'request' | 'completion'; description: string | null; created_at: string }[];
  allowed: { assign: boolean; reassign: boolean; cancel: boolean; nextStatuses: RequestStatus[]; needsFinalAmount?: boolean };
}

export interface Candidate {
  id: number; name: string; business_name: string | null; city: string; area: string | null; availability: string;
  active_jobs: number; rating_avg: number | null; has_category: boolean; distance_km: number | null;
  /** live = shared position (fresh); base = registered workshop location. */
  distance_basis: 'live' | 'base' | null;
  within_radius: boolean; eligible: boolean; issues: string[];
}

/* ---------------- Phase 2 ---------------- */
export interface TrackingSnapshot {
  generated_at: string;
  fresh_minutes: number;
  mode: 'demo' | 'live';
  requests: {
    id: string; status: RequestStatus; priority: Priority; created_at: string; updated_at: string;
    city: string | null; address: string | null; lat: number | null; lng: number | null; category: string;
    customer_name: string | null; mechanic_id: number | null; mechanic_name: string | null; mechanic_distance_km: number | null;
  }[];
  mechanics: {
    id: number; name: string; business_name: string | null; city: string; area: string | null;
    availability: string; sharing: boolean; state: 'assigned' | 'available' | 'offline'; active_request_id: string | null;
    position: { lat: number; lng: number; updated_at: string; fresh: boolean } | null;
  }[];
  summary: {
    activeRequests: number; unassigned: number; emergency: number; mechanicsAvailable: number; mechanicsAssigned: number;
    liveFresh: number; liveStale: number; notSharing: number;
  };
  cities: string[];
}

export type TicketType = 'complaint' | 'support';
export type TicketStatus = 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface SupportMeta {
  categories: Record<TicketType, Record<string, string>>;
  statuses: Record<TicketStatus, string>;
  assignees: { id: number; name: string; role: string }[];
}

export interface TicketRow {
  id: string; type: TicketType; category: string; subject: string; status: TicketStatus; priority: TicketPriority;
  channel: string; request_id: string | null; created_at: string; updated_at: string; resolved_at: string | null; is_demo: number;
  user_id: number; customer_name: string; assignee_id: number | null; assignee_name: string | null;
}

export interface TicketDetail {
  ticket: TicketRow & { description: string; resolution: string | null; category_label: string; mechanic_id: number | null; assigned_to: number | null };
  customer: { id: number; name: string; phone: string; email: string | null; city: string | null; status: string; blocked: boolean; contact_masked: boolean };
  request: { id: string; status: RequestStatus; created_at: string; city: string | null; category: string; mechanic_name: string | null; mechanic_id: number | null } | null;
  mechanic: { id: number; name: string; business_name: string | null; verification_status: VerificationStatus } | null;
  activity: { id: number; kind: 'created' | 'note' | 'status' | 'assignment'; body: string | null; created_at: string; staff_name: string | null }[];
  assignee: { id: number; name: string } | null;
  allowed: { transitions: TicketStatus[] };
}

export interface ReviewRow {
  id: number; rating: number; comment: string | null; created_at: string; flagged: boolean; flag_reason: string | null;
  flagged_at: string | null; flagged_by_name: string | null; request_id: string | null; is_demo: number;
  user_id: number | null; customer_name: string | null; mechanic_id: number; mechanic_name: string; category: string | null;
}

export interface ReviewSummary {
  overall: { avg: number | null; count: number; distribution: { stars: number; count: number }[] };
  last30: { avg: number | null; count: number; low: number; prevAvg: number | null };
  flagged: number;
  trend: { month: string; avg: number | null; reviews: number }[];
  byCategory: { name: string; avg: number; count: number }[];
}

export interface MechanicRating {
  id: number; name: string; city: string; verification_status: VerificationStatus;
  avg: number; count: number; low: number; last_review_at: string;
}

export type NotificationKind = 'service' | 'emergency' | 'general';
export interface AudienceInput { type: string; city?: string; userIds?: number[] }
export interface AudiencePreview { label: string; users: number; mechanics: number; total: number; excluded: number }
export interface NotificationRow {
  id: number; kind: NotificationKind; title: string; body: string; audience_label: string; recipient_count: number;
  created_at: string; sender_name: string | null; awaiting: number; delivered: number; failed: number;
}

export interface StaffMember {
  id: number; email: string; name: string; role: string; roleLabel: string; status: 'active' | 'disabled';
  last_login_at: string | null; created_at: string; locked: boolean; locked_until: string | null;
  must_change_password: boolean; is_demo: number;
}
export interface RoleInfo { id: string; label: string; description: string; permissions: Permission[]; activeStaff: number }
export interface RolesResponse {
  roles: RoleInfo[];
  permissions: Record<Permission, string>;
  groups: [string, Permission[]][];
}
