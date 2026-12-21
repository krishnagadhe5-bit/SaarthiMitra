export type Lang = 'en' | 'hi' | 'mr';
export type KycStatus = 'NOT_SUBMITTED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'RESUBMISSION_REQUIRED';

export interface ServerConfig {
  otpMode: string;
  devSimulatorEnabled: boolean;
  serviceRadiusKm: number;
  maxServiceRadiusKm: number;
  payments: { mode: 'DEMO' | 'LIVE'; upiEnabled: boolean };
  pushNotifications: boolean;
  /** false while no request service (mechanic / shop network) is connected: requests are saved on the phone only. */
  requestsEnabled?: boolean;
}

export interface OtpResponse {
  sent: boolean;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  smsDelivered?: boolean;
  /** "email": the server emailed the code; "supabase": Supabase emails and checks it; "demo": the demo password is asked instead. */
  channel?: 'email' | 'demo' | 'supabase';
  /** Only in local mode or the older phone flow: a code to show on screen. Never sent for email codes. */
  devOtp?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface DriverDocument {
  id: string;
  docType: 'LICENCE_FRONT' | 'LICENCE_BACK';
  status: string;
  remarks: string | null;
  url: string;
  createdAt: string;
}

export interface DriverProfile {
  id: string;
  countryCode: string;
  phone: string;
  memberSince: string;
  fullName: string;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  emergencyContact: string | null;
  preferredLanguage: Lang;
  photoUrl: string | null;
  licence: { number: string | null; type: string | null; issuingState: string | null; expiryDate: string | null };
  kyc: { status: KycStatus; remarks: string | null };
  documents: DriverDocument[];
  locationSharingConsent: boolean;
  notificationPrefs: { service?: boolean; announcements?: boolean };
  truckCount: number;
}

export interface TyreInfo {
  tyreSize: string;
  tyreType?: string | null;
  tubeType?: string | null;
  tyreCount?: number | null;
  specifications?: string | null;
  spareAvailable: boolean;
}

/** Size and weight details a truck router needs. Typed by the driver; ranges are checked in utils/truckProfile.ts. */
export interface TruckDimensions {
  heightM: number | null;
  widthM: number | null;
  lengthM: number | null;
  /** Gross vehicle weight in tonnes. */
  grossWeightT: number | null;
  /** Heaviest axle load in tonnes (optional). */
  weightPerAxleT: number | null;
  trailerCount: number;
}

export interface Truck {
  id: string;
  registrationNumber: string;
  model: string | null;
  manufacturer: string | null;
  truckType: string | null;
  axles: number | null;
  fuelType: string | null;
  photoUrl: string | null;
  rcUrl: string | null;
  verificationStatus: string;
  /** The SaarthiMitra team's note on the last review (e.g. why the RC was rejected). */
  verificationRemarks?: string | null;
  isPrimary: boolean;
  tyre: TyreInfo | null;
  /** null until the driver enters the truck's size and weight. */
  dimensions?: TruckDimensions | null;
  createdAt: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface LocationPayload extends GeoPoint {
  accuracy?: number | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  source: 'GPS' | 'MANUAL';
}

export interface Provider {
  id: string;
  type: 'MECHANIC' | 'TYRE_SHOP';
  name: string;
  phone: string | null;
  address: string | null;
  skills: string[];
  specialization: string | null;
  experienceYears: number | null;
  serviceArea: string | null;
  brands: string[];
  tyreSizes: string[];
  verificationStatus: string;
  /** null = unknown (e.g. places from OpenStreetMap do not say whether they are open or available). */
  isAvailable: boolean | null;
  ratingAvg: number | null;
  ratingCount: number;
  isSample: boolean;
  /** Set for a mechanic who comes to the driver: the area they cover, e.g. "Shiroli – Sangli". Listed first. */
  comesTo?: string | null;
  /** The mechanic's own name, when it is not the name of the listing. */
  mechanicName?: string | null;
  /** Where the listing comes from, e.g. 'OSM' for OpenStreetMap. Such places are not verified by SaarthiMitra. */
  source?: string;
  website?: string | null;
  openingHours?: string | null;
  location?: GeoPoint;
  distanceKm?: number;
  listsRequestedSize?: boolean | null;
  reviews?: { stars: number; comment: string | null; at: string }[];
}

export interface ShopResponse {
  id: string;
  status: 'PENDING' | 'AVAILABLE' | 'NO_STOCK' | 'REJECTED' | 'SELECTED' | 'NOT_SELECTED';
  stockQuantity: number | null;
  brands: string[];
  priceAmount: number | null;
  note: string | null;
  distanceKm: number | null;
  respondedAt: string | null;
  shop: Provider;
}

export interface HistoryEntry {
  status: string;
  label: string;
  note: string | null;
  actorType: 'DRIVER' | 'PROVIDER' | 'SYSTEM' | 'SIMULATOR';
  at: string;
}

export type RequestType = 'BREAKDOWN' | 'TYRE' | 'MECHANIC';

export interface ServiceRequest {
  id: string;
  publicId: string;
  type: RequestType;
  status: string;
  statusLabel: string;
  isTerminal: boolean;
  canCancel: boolean;
  /** true once the mechanic is within 1 km or has arrived: the request can no longer be cancelled from the app. */
  cancelLocked?: boolean;
  canRetrySearch: boolean;
  /** Server: no mechanic accepted in time. Absent on older servers / local mode. */
  expired?: boolean;
  /** Server: how many nearby mechanics the request was sent to (0 = none online in range). Absent on older servers. */
  mechanicsNotified?: number;
  /** Server: the mechanic accepted but is not coming, so the driver may cancel even when cancelLocked. */
  canCancelNoShow?: boolean;
  description: string | null;
  submittedVia: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  driverConfirmedAt: string | null;
  cancelReason: string | null;
  location: (GeoPoint & { address: string | null; city: string | null; state: string | null; source: string }) | null;
  truck: { id: string; registrationNumber: string; model: string | null; manufacturer: string | null; truckType: string | null } | null;
  breakdown: { category: string } | null;
  tyre: {
    tyreSize: string; brandPreference: string | null; tyreType: string | null; tubeType: string | null;
    quantityRequired: number; damagedCount: number; positions: string[]; otherSpecs: string | null;
    needsFitting: boolean; selectedResponseId: string | null;
  } | null;
  assignment: {
    id: string;
    status: string;
    distanceKm: number | null;
    etaMinutes: number | null;
    sharedLocation: (GeoPoint & { at: string }) | null;
    provider: Provider | null;
  } | null;
  shopResponses: ShopResponse[];
  history: HistoryEntry[];
  media: { id: string; mimeType: string; description: string | null; url: string }[];
  cost: { amount: number; currency: string } | null;
  paymentStatus: string;
  payment: { mode: string; status: string; amount: number; transactionRef: string; at: string; isDemo: boolean } | null;
  rating: number | null;
  feedback: string | null;
}

export interface ServiceSummary {
  id: string;
  publicId: string;
  type: RequestType;
  status: string;
  statusLabel: string;
  createdAt: string;
  category: string | null;
  location: ServiceRequest['location'];
  providerName: string | null;
  paymentStatus: string;
  cost: { amount: number; currency: string } | null;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  requestId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface FoodPlace {
  id: string;
  name: string;
  kind: string;
  cuisines: string[];
  foodInfo: string | null;
  phone: string | null;
  address: string | null;
  location: GeoPoint;
  truckParking: boolean;
  verificationStatus: string;
  isSample: boolean;
  source?: string;
  openingHours?: string | null;
  distanceKm?: number;
  /** Google Maps rating (1–5) and review count, only when Google returned them. */
  rating?: number | null;
  ratingCount?: number | null;
  /** true / false from Google's opening hours; null when unknown. */
  openNow?: boolean | null;
  weekdayHours?: string[] | null;
  photoUrl?: string | null;
  /** Author of the photo, shown with it as Google requires. */
  photoAttribution?: string | null;
  googleMapsUri?: string | null;
  offRouteKm?: number;
  alongRouteKm?: number;
}

export interface SafetyZone {
  id: string;
  type: 'UNSAFE' | 'NIGHT_RISK';
  name: string;
  description: string;
  center: GeoPoint;
  radiusM: number;
  nightStartHour: number | null;
  nightEndHour: number | null;
  isSample: boolean;
}

export interface PaymentRecord {
  id: string;
  requestId: string;
  publicId: string;
  amount: number;
  currency: string;
  mode: string;
  isDemo: boolean;
  status: string;
  transactionRef: string;
  at: string;
}

export interface ServiceMessage {
  id: string;
  senderType: string;
  body: string;
  mediaUrl?: string | null;
  createdAt: string;
}

export interface RouteSuggestions {
  routeKm: number;
  isStraightLine: boolean;
  corridorKm: number;
  mechanics: (Provider & { offRouteKm: number; alongRouteKm: number })[];
  tyreShops: (Provider & { offRouteKm: number; alongRouteKm: number })[];
  food: FoodPlace[];
}
