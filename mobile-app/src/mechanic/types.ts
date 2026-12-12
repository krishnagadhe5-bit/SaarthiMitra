export type VerificationStatus =
  | "profile_incomplete"
  | "verification_pending"
  | "approved"
  | "rejected"
  | "additional_info_required";

export const STATUS_LABEL: Record<VerificationStatus, string> = {
  profile_incomplete: "Profile Incomplete",
  verification_pending: "Verification Pending",
  approved: "Approved",
  rejected: "Rejected",
  additional_info_required: "Additional Information Required",
};

export interface LatLng { lat: number; lng: number }

export interface PersonalInfo {
  fullName: string;
  photo?: string;
  mobile: string;
  email: string;
  language: string;
  experienceYears: string;
  bio: string;
}

export type GarageType = "own" | "works_at" | "independent";

export interface GarageInfo {
  type: GarageType;
  name: string;
  address: string;
  city: string;
  district: string;
  state: string;
  pin: string;
  location?: LatLng;
  photos: string[];
  phone: string;
  staffCount: string;
}

export type SkillId =
  | "engine" | "tyre" | "brake" | "electrical" | "clutch"
  | "suspension" | "cooling" | "fuel" | "general" | "other";

export interface SkillsInfo {
  selected: SkillId[];
  experience: Partial<Record<SkillId, string>>;
  vehicleTypes: string[];
  tools: string;
  roadside: boolean;
  hasServiceVehicle: boolean;
}

export interface AvailabilityInfo {
  days: string[];
  from: string;
  to: string;
  emergency247: boolean;
  serviceAreas: string;
  maxDistanceKm: number;
  available: boolean;
}

export interface DocFile { name: string; data: string }

export interface DocumentsInfo {
  idType: string;
  idProof?: DocFile;
  certificates: DocFile[];
}

export interface Settings {
  notifyPush: boolean;
  notifySms: boolean;
  notifyEmail: boolean;
  notifySound: boolean;
}

export interface BankInfo { holder: string; upi: string }

export interface Mechanic {
  id: string;
  mobile: string;
  personal: PersonalInfo;
  garage: GarageInfo;
  skills: SkillsInfo;
  availability: AvailabilityInfo;
  documents: DocumentsInfo;
  bank: BankInfo;
  settings: Settings;
  status: VerificationStatus;
  statusNote?: string;
  /** Name, garage, city or ID changed after approval: with staff for approval; drivers keep seeing the verified details meanwhile. */
  profileChangePending?: boolean;
  /** furthest onboarding step fully saved (0-5); 6 steps total incl. review */
  progress: number;
  createdAt: string;
  submittedAt?: string;
}

/** Mechanic as exposed to the UI: never includes credentials */
export type MechanicView = Mechanic;

export type JobStatus =
  | "accepted" | "travelling" | "arrived" | "inspecting"
  | "repairing" | "waiting_parts" | "completed";

export const JOB_STEPS: { id: JobStatus; label: string; hint: string }[] = [
  { id: "accepted", label: "Request Accepted", hint: "You have taken this job" },
  { id: "travelling", label: "Travelling to Location", hint: "On the way to the driver" },
  { id: "arrived", label: "Arrived at Location", hint: "You reached the truck" },
  { id: "inspecting", label: "Inspection Started", hint: "Checking the fault" },
  { id: "repairing", label: "Repair in Progress", hint: "Work is underway" },
  { id: "waiting_parts", label: "Waiting for Spare Parts", hint: "Only when a part is needed" },
  { id: "completed", label: "Repair Completed", hint: "Submit the completion report" },
];

/**
 * The progress the mechanic sees. Inspection, repair and waiting-for-parts stages were removed from the
 * visible workflow; jobs stored before that may still carry those statuses and are shown as "Arrived".
 */
export const VISIBLE_STEPS: { id: JobStatus; label: string; hint: string }[] = [
  { id: "accepted", label: "Request Accepted", hint: "You have taken this job" },
  { id: "travelling", label: "Travelling to Location", hint: "Detected from your phone's location" },
  { id: "arrived", label: "Arrived at Location", hint: "Detected when you are near the truck" },
  { id: "completed", label: "Repair Completed", hint: "Submit the completion report" },
];

/** One charge on the completion report / receipt. Line total = qty x unitPrice. */
export interface ChargeLine { name: string; qty: number; unitPrice: number }

export interface Completion {
  /** Selected repair issues (from the issue list). Absent on reports saved before the issue list existed. */
  issues?: string[];
  otherIssue?: string;
  /** Legacy free-text description; new reports store the issues joined. */
  description: string;
  /** Legacy field, no longer collected. */
  workPerformed?: string;
  partsUsed: string;
  items?: ChargeLine[];
  labour?: number;
  /** Invoice total = sum of item lines + labour. */
  amount: number;
  completedAt: string;
  photos: string[];
}

export interface ServiceRequest {
  id: string;
  /** true for sample data; only ever visible to demoFor mechanic and always labelled */
  isDemo: boolean;
  demoFor?: string;
  driver: { name: string; phone: string };
  truck: { registration: string; model: string };
  breakdownType: string;
  location: LatLng & { address: string };
  description: string;
  photos: string[];
  createdAt: string;
  status: "open" | "accepted" | "completed" | "cancelled";
  mechanicId?: string;
  jobStatus?: JobStatus;
  /** `by` says how a step was recorded: the phone's location or the mechanic's own tap. */
  timeline: { status: JobStatus; at: string; by?: "gps" | "manual" }[];
  neededParts?: string;
  completion?: Completion;
  /** Local receipt number, created the first time a receipt is generated and then reused. */
  invoice?: { number: string; createdAt: string };
  /** Repair completion and payment are tracked independently. `amount` is what was recorded as received. */
  payment: { status: "not_due" | "awaiting_driver" | "paid"; rating?: number; feedback?: string; paidAt?: string; amount?: number };
}

/** `distanceKm` is straight-line km, or null when the mechanic's position is unknown. `distanceFrom` says what it was measured from. */
export type RequestView = ServiceRequest & { distanceKm: number | null; distanceFrom?: "location" | "garage" };

export interface Shop {
  id: string;
  name: string;
  address: string;
  phone: string;
  location: LatLng;
  parts: string[];
  hours: string;
  isSample: boolean;
}
export type ShopView = Shop & { distanceKm: number };

export type NoticeKind = "accepted" | "completed" | "paid" | "account" | "info";
/** `kind` is absent on notices stored before it existed; treat those as "info". */
export interface Notice { id: string; mechanicId: string; text: string; kind?: NoticeKind; at: string; read: boolean }
