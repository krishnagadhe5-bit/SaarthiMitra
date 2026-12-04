/**
 * LOCAL MODE (no backend yet)
 *
 * While LOCAL_MODE is true the app makes no calls to a SaarthiMitra server. `api.*` calls are answered by
 * src/local/server.ts, which keeps the driver's profile, trucks and settings on this phone.
 *
 * What is REAL in local mode
 *  - GPS location and distances.
 *  - Nearby mechanics, tyre shops and food places, read from OpenStreetMap (src/local/places.ts).
 *    They are not verified by SaarthiMitra and carry no ratings, stock, prices or availability.
 *
 * What is NOT available in local mode (and is never pretended)
 *  - SMS OTP: a fixed dummy OTP is accepted instead. It is not real authentication.
 *  - Sending SOS / tyre / mechanic requests: there is no provider network, so requests are saved on the
 *    phone as "NOT SENT". Nothing is delivered, assigned, accepted or tracked.
 *  - Payments, provider replies, live tracking, KYC review.
 *
 * To connect a real backend later set EXPO_PUBLIC_LOCAL_MODE=false and EXPO_PUBLIC_API_URL.
 */
export const LOCAL_MODE = process.env.EXPO_PUBLIC_LOCAL_MODE !== 'false';

/** Accepted in place of an SMS OTP while no SMS service is connected. */
export const DUMMY_OTP = '123456';
