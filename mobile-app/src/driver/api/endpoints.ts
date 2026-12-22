import { apiRequest } from './client';
import { LOCAL_MODE } from '../local/config';
import { setFoodSource, setListedGaragesSource } from '../local/server';
import type {
  AppNotification, AuthTokens, TruckDimensions, DriverProfile, FoodPlace, GeoPoint, Lang, LocationPayload, OtpResponse, PaymentRecord,
  Provider, RouteSuggestions, SafetyZone, ServerConfig, ServiceMessage, ServiceRequest, ServiceSummary, Truck, TyreInfo,
} from '../types';

const qs = (params: Record<string, string | number | boolean | undefined | null>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');

export interface RegisterInput {
  fullName: string;
  countryCode: string;
  phone: string;
  email?: string;
  address: string;
  state: string;
  city: string;
  preferredLanguage: Lang;
}

export interface TruckInput {
  registrationNumber: string;
  model?: string | null;
  manufacturer?: string | null;
  truckType?: string | null;
  axles?: number | null;
  fuelType?: string | null;
  isPrimary?: boolean;
  tyre?: TyreInfo | null;
  dimensions?: TruckDimensions | null;
}

export interface BreakdownInput {
  clientRequestId: string;
  truckId?: string | null;
  category: string;
  description?: string | null;
  location: LocationPayload;
}

export interface TyreInput {
  clientRequestId: string;
  truckId?: string | null;
  tyreSize: string;
  brandPreference?: string | null;
  tyreType?: string | null;
  tubeType?: string | null;
  quantityRequired: number;
  damagedCount: number;
  positions: string[];
  otherSpecs?: string | null;
  needsFitting: boolean;
  description?: string | null;
  /** Tyre shop the driver prefers (chosen from the nearby list). The shop has NOT been contacted. */
  preferredShop?: { id: string; name: string; phone: string | null; address: string | null } | null;
  location: LocationPayload;
}

export const api = {
  // Auth
  config: () => apiRequest<ServerConfig>('/auth/config', { auth: false }),
  register: (b: RegisterInput) => apiRequest<OtpResponse>('/auth/email/register', { method: 'POST', body: b, auth: false }),
  sendEmailCode: (email: string, purpose: 'LOGIN' | 'REGISTER') =>
    apiRequest<OtpResponse>('/auth/email/send-code', { method: 'POST', body: { email, purpose }, auth: false }),
  verifyEmailCode: (email: string, code: string, purpose: 'LOGIN' | 'REGISTER') =>
    apiRequest<AuthTokens & { isNewUser: boolean; userId: string }>('/auth/email/verify', { method: 'POST', body: { email, code, purpose }, auth: false }),
  /** Supabase email codes (see auth/emailCode.ts): the server checks the form first, then takes Supabase's token. */
  supabaseEmailStart: (b: { purpose: 'LOGIN' | 'REGISTER'; email?: string } & Partial<RegisterInput>) =>
    apiRequest<OtpResponse>('/auth/email/supabase/start', { method: 'POST', body: b, auth: false }),
  supabaseEmailFinish: (accessToken: string, purpose: 'LOGIN' | 'REGISTER') =>
    apiRequest<AuthTokens & { isNewUser: boolean; userId: string }>('/auth/email/supabase/finish', { method: 'POST', body: { accessToken, purpose }, auth: false }),
  logout: () => apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  // Delete account: fresh OTP, check it, then confirm. The server decides which account from the session.
  deletionSendOtp: () => apiRequest<OtpResponse>('/drivers/me/deletion/otp', { method: 'POST' }),
  deletionVerifyOtp: (otp: string) => apiRequest<{ verified: boolean; validForSeconds: number }>('/drivers/me/deletion/verify', { method: 'POST', body: { otp } }),
  deletionConfirm: () => apiRequest<{ status: 'DELETED'; processed: boolean; alreadyDeleted: boolean }>('/drivers/me/deletion/confirm', { method: 'POST', body: { confirm: true } }),

  // Driver
  me: () => apiRequest<DriverProfile>('/drivers/me'),
  updateMe: (b: Record<string, unknown>) => apiRequest<DriverProfile>('/drivers/me', { method: 'PUT', body: b }),
  uploadPhoto: (form: FormData) => apiRequest<DriverProfile>('/drivers/photo', { method: 'POST', form }),
  uploadDocument: (form: FormData) => apiRequest<DriverProfile>('/drivers/documents', { method: 'POST', form }),
  submitKyc: () => apiRequest<DriverProfile>('/drivers/kyc/submit', { method: 'POST' }),

  // Trucks
  trucks: () => apiRequest<Truck[]>('/trucks'),
  truck: (id: string) => apiRequest<Truck>(`/trucks/${id}`),
  createTruck: (b: TruckInput) => apiRequest<Truck>('/trucks', { method: 'POST', body: b }),
  updateTruck: (id: string, b: Partial<TruckInput>) => apiRequest<Truck>(`/trucks/${id}`, { method: 'PUT', body: b }),
  uploadTruckDocument: (id: string, form: FormData) => apiRequest<Truck>(`/trucks/${id}/documents`, { method: 'POST', form }),

  // Requests
  createBreakdown: (b: BreakdownInput) => apiRequest<ServiceRequest>('/requests/breakdown', { method: 'POST', body: b }),
  createTyre: (b: TyreInput) => apiRequest<ServiceRequest>('/requests/tyre', { method: 'POST', body: b }),
  activeRequests: () => apiRequest<{ active: ServiceRequest[]; awaitingAction: ServiceRequest[] }>('/requests/active'),
  request: (id: string) => apiRequest<ServiceRequest>(`/requests/${id}`),
  cancelRequest: (id: string, reason?: string) => apiRequest<ServiceRequest>(`/requests/${id}/cancel`, { method: 'POST', body: { reason } }),
  retrySearch: (id: string) => apiRequest<ServiceRequest>(`/requests/${id}/retry-search`, { method: 'POST' }),
  selectShop: (id: string, responseId: string) => apiRequest<ServiceRequest>(`/requests/${id}/shop-selection`, { method: 'POST', body: { responseId } }),
  setFitting: (id: string, needsFitting: boolean) => apiRequest<ServiceRequest>(`/requests/${id}/fitting`, { method: 'PATCH', body: { needsFitting } }),
  uploadRequestMedia: (id: string, form: FormData) => apiRequest<ServiceRequest>(`/requests/${id}/media`, { method: 'POST', form }),
  confirmCompletion: (id: string) => apiRequest<ServiceRequest>(`/requests/${id}/confirm-completion`, { method: 'POST' }),
  payDemo: (id: string, simulateFailure = false) => apiRequest<ServiceRequest>(`/requests/${id}/payment`, { method: 'POST', body: { mode: 'DEMO', simulateFailure } }),
  messages: (id: string) => apiRequest<ServiceMessage[]>(`/requests/${id}/messages`),
  sendMessage: (id: string, body: string) => apiRequest<ServiceMessage>(`/requests/${id}/messages`, { method: 'POST', body: { body } }),

  // Discovery
  nearbyMechanics: (p: GeoPoint & { radiusKm?: number; category?: string; availableOnly?: boolean; minRating?: number }) =>
    apiRequest<{ radiusKm: number; items: Provider[] }>(`/mechanics/nearby?${qs({ ...p })}`),
  mechanic: (id: string) => apiRequest<Provider>(`/mechanics/${id}`),
  requestMechanic: (b: { mechanicId: string; clientRequestId: string; category: string; description?: string; truckId?: string | null; location: LocationPayload }) =>
    apiRequest<ServiceRequest>('/mechanic-requests', { method: 'POST', body: b }),
  nearbyTyreShops: (p: GeoPoint & { radiusKm?: number; tyreSize?: string }) =>
    apiRequest<{ radiusKm: number; items: Provider[] }>(`/tyre-shops/nearby?${qs({ ...p })}`),
  /** source: 'GOOGLE' (default) or 'OSM'. q = name search, category = Google category (see places/googlePlaces.ts). */
  /** OpenStreetMap places. category: ALL | RESTAURANT | DHABA | HOTEL | CAFE | FAST_FOOD; q = name search; fresh = Refresh. */
  nearbyFood: (p: GeoPoint & { radiusKm?: number; q?: string; category?: string; fresh?: boolean }) => apiRequest<{ radiusKm: number; items: FoodPlace[]; truncated?: boolean }>(`/food/nearby?${qs({ ...p, fresh: p.fresh ? 1 : undefined })}`),
  tyreShop: (id: string) => apiRequest<Provider>(`/tyre-shops/${id}`),
  foodPlace: (id: string) => apiRequest<FoodPlace>(`/food/${id}`),
  routeSuggestions: (points: GeoPoint[], corridorKm = 5) =>
    apiRequest<RouteSuggestions>('/route/suggestions', { method: 'POST', body: { points, corridorKm, isStraightLine: true } }),
  safetyZones: (p: GeoPoint) => apiRequest<SafetyZone[]>(`/safety/zones?${qs({ ...p })}`),

  // Services
  history: (bucket: string) => apiRequest<ServiceSummary[]>(`/services/history?bucket=${bucket}`),
  feedback: (id: string, b: { stars: number; comment?: string; complaint?: { category: string; description: string } }) =>
    apiRequest<ServiceRequest>(`/services/${id}/feedback`, { method: 'POST', body: b }),
  payments: () => apiRequest<PaymentRecord[]>('/payments/history'),
  report: (b: { requestId?: string | null; category: string; description: string }) => apiRequest<{ id: string }>('/reports', { method: 'POST', body: b }),

  // Notifications
  notifications: () => apiRequest<{ unread: number; items: AppNotification[] }>('/notifications'),
  markRead: (id: string) => apiRequest<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllRead: () => apiRequest<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),
  /** Links this phone's Firebase token to the signed-in driver (see src/push/push.ts). */
  registerPush: (token: string, platform: 'android' | 'ios') => apiRequest<{ ok: boolean; pushEnabled: boolean }>('/push/register', { method: 'POST', body: { token, platform } }),
  unregisterPush: (token: string) => apiRequest<{ ok: boolean }>('/push/unregister', { method: 'POST', body: { token } }),

  // Development simulator (only works when the backend enables it; every step is labelled SIMULATOR)
  devSampleData: (p: GeoPoint) => apiRequest<{ created: boolean; reason?: string }>('/dev/sample-data', { method: 'POST', body: p }),
  devSimulate: (id: string, action: string, data: Record<string, unknown> = {}) =>
    apiRequest<ServiceRequest>(`/dev/requests/${id}/simulate`, { method: 'POST', body: { action, data } }),
  devKycDecision: (decision: string) => apiRequest<{ ok: boolean }>('/dev/kyc-decision', { method: 'POST', body: { decision } }),
};

/** A garage SaarthiMitra surveyed, or a mechanic registered in the mechanic app (server: GET /garages/nearby). */
interface ListedGarage { id: string; name: string; phone: string; address: string | null; city: string | null; repairs: string | null; location: GeoPoint | null; distanceKm: number | null; comesTo?: string | null; mechanicName?: string | null; registered?: boolean; available?: boolean }

/** A food place from the server's copy of free map data (server: GET /food-places/nearby). */
interface ServerFoodPlace { id: string; name: string; kind: string; phone: string | null; address: string | null; location: GeoPoint; distanceKm: number }

if (!LOCAL_MODE) {
  setFoodSource(async ({ center, radiusKm, category, query }) => {
    const r = await apiRequest<{ items: ServerFoodPlace[]; truncated: boolean }>(`/food-places/nearby?${qs({ lat: center.lat, lng: center.lng, radiusKm, category, q: query })}`);
    return {
      truncated: r.truncated,
      items: r.items.map((p): FoodPlace => ({ ...p, cuisines: [], foodInfo: null, truckParking: false, verificationStatus: 'UNVERIFIED', isSample: false, source: 'OVERTURE' })),
    };
  });
  setListedGaragesSource(async (center, radiusKm) => {
    const r = await apiRequest<{ items: ListedGarage[] }>(`/garages/nearby?${qs({ lat: center.lat, lng: center.lng, radiusKm })}`);
    return r.items.map((g): Provider => ({
      id: g.id, type: 'MECHANIC', name: g.name, phone: g.phone, address: g.address, skills: [], specialization: g.repairs,
      // Registered mechanics were approved by SaarthiMitra staff and have an Available switch; surveyed garages have neither.
      experienceYears: null, serviceArea: g.city, brands: [], tyreSizes: [], verificationStatus: g.registered ? 'VERIFIED' : 'UNVERIFIED',
      isAvailable: g.registered ? !!g.available : null,
      ratingAvg: null, ratingCount: 0, isSample: false, source: 'SAARTHIMITRA', website: null, openingHours: null,
      location: g.location ?? undefined, distanceKm: g.distanceKm ?? undefined, comesTo: g.comesTo ?? null, mechanicName: g.mechanicName ?? null,
    }));
  });
}
