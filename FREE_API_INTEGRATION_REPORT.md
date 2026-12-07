# SaarthiMitra: free API integration report

Date: 8 December 2026

Scope: the truck driver app and the mechanic app (`mobile-app/`), the admin dashboard (`admin-dashboard/web`) and the shared backend (`admin-dashboard/server`). The customer app and the company website are not in this repository and were skipped, so the EmailJS contact form was not checked.

Nothing in this report is deployed. All work is local and waits for you to push and deploy.

## 1. Status at a glance

| Integration | Status | What is still needed |
|---|---|---|
| Supabase PostgreSQL | Already present, in use | Nothing |
| Supabase Storage | Already present; signed links added | Deploy, then check one photo opens in the admin dashboard |
| GPS and device location | Already present; position sharing while Available added | Test on a phone |
| Maps | Already present (OpenStreetMap in admin, Google map tiles in the Android app) | Nothing. The admin map was kept on Leaflet + OpenStreetMap as you decided |
| Firebase Cloud Messaging | **Code complete, NOT yet working** | Firebase project, two credentials, a new APK, a real delivery test (section 4) |
| Google Analytics | **Code complete, NOT yet working** | A GA4 property and two values on the server (section 5) |
| EmailJS | Not checked | The website is outside this repository |
| Backend API | Already present; four endpoints added | Nothing |
| `.env.example` | Server file added, app file extended | Nothing |

Firebase and Google Analytics are not marked complete. Their code is tested against a stand-in for Google's servers, which proves what the backend would send, not that a phone receives it.

## 2. What was already present

- **Database.** PostgreSQL only. With `DATABASE_URL` set the server uses Supabase; tables are created at startup; row level security is on for every table; relationships between drivers, mechanics, trucks, requests, events and photos are enforced by foreign keys.
- **Storage.** A private Supabase bucket (`uploads`), written only by the backend with the service-role key. Folders per kind (`requests/<id>/`, `mechanic-<id>/`, driver files). Type checked from the file's first bytes (JPG, PNG, WebP, PDF for documents), 12 MB limit.
- **Location.** Permission requests with handling for refusal and GPS off; driver position on every request; mechanic position during a job; the 1 km cancel lock. No background tracking anywhere.
- **Maps.** Admin: Leaflet with OpenStreetMap, no key and no billing. App: `react-native-maps` (Google tiles on Android through `GOOGLE_MAPS_ANDROID_API_KEY`), optional Google Places and HERE keys that are off until set.
- **API.** OTP sign-in for both apps, password sign-in for staff, profiles, trucks, requests (create, view, accept, assign, status, cancel, complete), nearby requests, live tracking, in-app notifications, admin statistics, verification, reports, Excel export.
- **Security.** scrypt password hashing, role permissions enforced by the API, CSRF protection and Strict cookies for staff, secure headers, rate limits on sign-in and OTP, bearer tokens stored only as hashes.

## 3. What was added

### Push notifications (Firebase Cloud Messaging)

Backend:
- Table `app_devices` holds each phone's token. A token belongs to the account that signed in on that phone last; at most 5 phones per account.
- `POST /api/v1/push/register` and `/push/unregister` (driver), `POST /api/v1/mechanic/push/register` and `/unregister` (mechanic). Signed-in apps only.
- `src/lib/push.js` sends through the Firebase Admin SDK. It is off until `FIREBASE_SERVICE_ACCOUNT` is set. Tokens Firebase reports as dead are deleted. A phone whose sign-in has expired gets nothing. A Firebase failure never fails the request that caused the notification.
- Every existing in-app notification is now also pushed, once, and only after the change is saved to the database. Refused or retried actions push nothing.
- New: mechanics who are approved, Available, free and within their service distance get a "New breakdown request" push (nearest 50 at most).
- Admin announcements (Notifications page) are now delivered when Firebase is connected: pushed, added to the in-app lists, and each recipient marked Sent or Failed. Without Firebase they stay "awaiting provider" as before.
- The settings the apps already had are respected: a driver's "Service updates" and "Announcements" switches and a mechanic's "App notifications" switch.

| Who | Pushed events |
|---|---|
| Driver | Request received, mechanic accepted, mechanic assigned by staff, on the way, within 1 km, arrived, completed, cancelled by staff, announcements |
| Mechanic | New request nearby, request accepted, assigned by staff, reassigned, driver cancelled, cancelled by staff, rating received, account approved or rejected, announcements |

Apps:
- `src/push/push.ts` is shared by both apps: permission, Android channels, the device token, token refresh, unregistering before logout, and opening the right screen when a notification is tapped.
- The driver app registers after sign-in. The mechanic app registers after sign-in and shows the permission dialog once the mechanic is approved; the existing "App notifications" switch turns it on and off.
- The app holds no Firebase secret. It needs only `google-services.json` at build time.

Not included: push to the admin dashboard. It is a website, so that needs browser push with a separate key. Staff see new requests, registrations and tickets on the dashboard as before.

### Signed links for private files
When files are in Supabase Storage, the backend still checks who is asking, then answers with a link to that one file that stops working after 5 minutes. The file no longer passes through the server, which saves the free host's memory and bandwidth. If signing fails, the file is sent through the server as before.

### Mechanic position while Available
The mechanic app sends one low-power position every 2 minutes while the mechanic is Available and the app is open (`POST /api/v1/mechanic/position`). The backend refuses positions from an offline mechanic, and going offline stops the last position being shown as live. There is no background tracking.

### Google Analytics
Events are sent from the backend (GA4 Measurement Protocol), so no Google script runs in the admin dashboard and no key sits in the app. Events: `sign_up`, `login`, `service_request_created`, `service_request_accepted`, `service_request_completed`, `service_request_cancelled`, `mechanic_registration_submitted`, each labelled with the app it came from. No names, phone numbers, locations, vehicle numbers or free text are sent; people are counted by a one-way code.

Not included: screen-by-screen usage inside the mobile app. That needs the Firebase Analytics SDK in the app and can be added after the Firebase project exists.

### Configuration
- `admin-dashboard/server/.env.example` lists every backend setting. `npm run dev` and `npm start` now read `server/.env` if it exists.
- `mobile-app/.env.example` gained `GOOGLE_SERVICES_JSON`.
- Both `.gitignore` files now exclude `google-services.json` and service-account files.

## 4. Manual setup: Firebase (needed for push)

Cost: Firebase's free Spark plan. No card is asked for. Do not choose the Blaze plan.

1. Open https://console.firebase.google.com/ and create a project named SaarthiMitra. You may enable Google Analytics when asked; it is free and gives you the property for section 5.
2. In the project, add an **Android** app with the package name `com.saarthimitra.app`. Download `google-services.json`.
3. Save that file as `mobile-app/google-services.json`. It is git-ignored; do not commit it.
4. Give it to the build. In `mobile-app/`, run:
   `eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment preview --environment production --visibility sensitive`
   (`eas env:create --help` shows the options if your EAS version differs.)
5. In Firebase: **Project settings → Service accounts → Generate new private key**. A JSON file downloads. This is a private key. Do not commit it, email it or paste it into any chat.
6. In Render: your service → **Environment** → add `FIREBASE_SERVICE_ACCOUNT` and paste the whole content of that JSON file as the value. Save. Then delete the downloaded file or keep it somewhere safe.
7. Push the code and let Render deploy. The log must show `push:  Firebase Cloud Messaging, project <your project id>`.
8. Build a new APK (`eas build -p android --profile preview`) and install it. Push does not work in Expo Go.

Delivery test, which decides whether this integration is complete:
1. Phone A: sign in as an approved mechanic, allow notifications, switch to Available, then put the app in the background.
2. Phone B: sign in as a driver, allow notifications, raise an SOS near the mechanic.
3. Phone A must show "New breakdown request". Tap it: the request opens. Accept it.
4. Phone B must show "Mechanic on your request".
5. In the admin dashboard, send an announcement to that driver: it must arrive and show as Sent.

## 5. Manual setup: Google Analytics (optional)

1. Open https://analytics.google.com/ and use the property Firebase created, or create one. Add a **Web** data stream if none exists (any URL of yours; it only provides the ID).
2. Copy the stream's **Measurement ID** (`G-XXXXXXXXXX`).
3. In the stream, open **Measurement Protocol API secrets** and create one.
4. In Render, add `GA_MEASUREMENT_ID` and `GA_API_SECRET`. The log must show `analytics: Google Analytics G-...`.
5. Sign in to the app and watch **Reports → Realtime** in Google Analytics.

Before you rely on analytics, add a line about usage statistics to your privacy policy.

## 6. Credentials: where each one belongs

| Credential | Where you get it | Where it goes | Secret? |
|---|---|---|---|
| `DATABASE_URL` | Supabase → Database → Session pooler | Render | Yes. Already set |
| `SUPABASE_URL` | Supabase → API | Render | No. Already set |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API | Render only | Yes. Already set. Never in the app |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase → Service accounts | Render only | Yes. Never in the app or the repository |
| `google-services.json` | Firebase → your Android app | EAS file variable `GOOGLE_SERVICES_JSON` | Not a private key, but kept out of the repository |
| `GA_MEASUREMENT_ID`, `GA_API_SECRET` | Google Analytics → data stream | Render | The secret, yes |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Google Cloud | EAS variable | Restrict it to the package name, the app's SHA-1 and "Maps SDK for Android" |

The mobile app contains no service-role key, no Firebase private key and no analytics secret.

## 7. Free-plan limits

These are the published limits as I know them. Plans change, so check each provider's pricing page before depending on a number.

| Service | Free plan | What happens at the limit |
|---|---|---|
| Render (free web service) | Sleeps after about 15 minutes without traffic; the next request takes up to a minute | The first SOS after a quiet period is slow. This is the limit most worth paying to remove |
| Supabase (free) | About 500 MB database, 1 GB file storage; a project with no activity for a week is paused | Uploads fail when storage is full; a paused project must be resumed by hand |
| Firebase Cloud Messaging | Free, with no message quota | Nothing |
| Google Analytics 4 | Free | Nothing at this scale |
| OpenStreetMap tiles (admin map) | Free for light use under their tile usage policy | Heavy traffic needs a paid tile provider |
| Google Maps SDK for Android | Map display in the Android app is free; Places and other web services have monthly free caps and need a billing account | Places is off until you set its key, so nothing can be charged |
| EAS Build (free) | A limited number of builds a month, with a queue | Wait for the next month or build locally |
| SMS for login codes | No free plan in India | Not connected. The login code is shown in the app, so a phone number is not yet proof of identity |

Cost protection in the code: no paid service is switched on by this work; photos are shrunk on the phone before upload; signed links take file traffic off the host; position updates are one every 2 minutes; a new-request push goes to at most 50 mechanics; sign-in and OTP are rate-limited.

## 8. Testing results

| Check | Result |
|---|---|
| Backend tests (`npm test` in `admin-dashboard/server`) | 44 of 44 pass, 8 of them new |
| Backend startup with an empty database | Starts; log reports database, file store, push off, analytics off |
| Firebase Admin SDK | Loads and initialises with a throwaway key; a wrong key leaves push off without stopping the server |
| Token registration, refresh ownership, removal, dead-token cleanup | Tested against a stand-in for Firebase |
| One push per event, none for refused or retried actions | Tested against a stand-in |
| Notification settings respected | Tested |
| Signed links: permission checked first, 404 when missing, fallback when signing fails | Tested with a stand-in store |
| Mechanic position only while Available | Tested |
| Analytics: only saved actions, no personal data in any event | Tested against a stand-in |
| Role permissions, authentication, existing features | Existing tests still pass |
| Admin dashboard build | Builds |
| Mobile app typecheck | Clean |
| Mobile app Android bundle (`expo export`) | Bundles |
| Mobile app translation checks | 6 of 6 pass |
| Mobile app lint | 4 errors and 7 warnings, all in code that existed before this work; none in new or changed lines |

Not tested, and why:
- **Real push delivery to a phone.** Needs your Firebase project and a new APK.
- **Signed links against real Supabase Storage.** Supabase keys exist only on Render. The fallback keeps files opening if signing fails.
- **Real Google Analytics delivery.** Needs your GA4 values.
- **Permission dialogs, map display and position sharing on a physical phone.** Need the installed APK.

## 9. Deployment

Do these in order, when you are ready.

1. Push the code to GitHub.
2. Render redeploys. No new variable is required: without the Firebase and Analytics values the server runs exactly as before, plus signed links and the position endpoint. The new table `app_devices` is created at startup; no existing table or row is changed.
3. Check the Render log for the four startup lines (database, files, push, analytics).
4. Open a request with a photo in the admin dashboard and confirm the photo shows.
5. Do sections 4 and 5 when you want push and analytics.
6. Build and install a new APK.

## 10. Remaining issues

- **The deployed server is behind.** When this work started, Render was still serving the version before the 1 km cancel lock (commit `98d3a2a`). Check the Render deploy log before or while deploying this.
- **OTP is not sent by SMS.** Anyone who knows a phone number can sign in as it until an SMS provider is connected.
- **One phone, one account for push.** A phone used for both the driver and the mechanic app receives notifications for whichever signed in last.
- **Driver cancel push** reaches only the mechanic who had taken the request, not mechanics who merely saw it in their list.
- **Lint errors in existing mechanic screens** were left alone because they are outside this work.

## 11. When you move to paid plans

| Need | Upgrade |
|---|---|
| No slow first request | Render paid instance |
| Real phone verification | An SMS provider with DLT registration, connected behind `SM_SMS_PROVIDER` |
| More data, no pausing, backups | Supabase Pro |
| Password-reset emails for staff | An email provider behind `SM_EMAIL_PROVIDER` |
| Food places, truck routes, tolls | Google Places and HERE keys (already supported, off until set) |
| Online payments | A payment gateway; the app currently records direct payment to the mechanic |
| iPhone push | An Apple Developer account and an APNs key in Firebase |
