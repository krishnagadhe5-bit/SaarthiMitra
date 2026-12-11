# SaarthiMitra Admin Console

Internal admin dashboard for the SaarthiMitra team. It is a **separate application**: it does not modify the public website (`sarthiMitraUI`) or the customer app (`SarthiMitra5`).

```
saarthimitra-admin/
├── server/   Admin API: Node 24 + Express 5 + PostgreSQL
└── web/      Admin UI: React 19 + TypeScript + Vite + Tailwind 4 + Recharts + Leaflet
```

## Why it has its own backend

Neither existing project has a backend. The customer app keeps everything in the browser's `localStorage`. Secure login, server-enforced permissions and audit logs can't be built in a frontend alone, so this console ships its own API and database.

## Running it locally

Requires Node.js 22.13+ (tested on 24).

```bash
# 1. Install
cd server && npm install
cd ../web && npm install

# 2. Create your login (the password is printed once). The database starts empty: no demo data.
cd ../server
npm run create-admin -- --email you@company.com --name "Your Name" --role super_admin
#   Optional, only to try the console with fake records (remove them again with: npm run clear:demo):
#   npm run seed:demo

# 3. Start (two terminals)
cd server && npm run dev              # API on http://127.0.0.1:4000
cd web && npm run dev                 # UI on http://localhost:5174 (proxies /api to the server)
```

Without any settings the server keeps its data on this computer: an embedded PostgreSQL in `server/data/pg` and uploaded files in `server/uploads/`. Neither is part of the repository, so a fresh clone or zip has no drivers, mechanics or requests until the mobile app sends some to it. To share one set of data between computers and deployments, point every copy at the same hosted database with `DATABASE_URL` (see *Database and file storage*).

Run the API tests with `cd server && npm test`.

**Production:** run `cd web && npm run build`, then `cd server && NODE_ENV=production npm start`. The server then serves `web/dist` itself. Put it behind HTTPS and set `SM_TRUST_PROXY` if a reverse proxy is in front.

### Deploying (for example on Render)

One Node web service runs everything: the API, the mobile app API and the built console.

| Setting | Value |
|---|---|
| Root directory | `admin-dashboard` |
| Build command | `cd web && npm ci --include=dev && npm run build && cd ../server && npm ci` |
| Start command | `cd server && npm start` |
| Health check path | `/api/health` |

| Environment variable | Value | Why |
|---|---|---|
| `NODE_VERSION` | `24` | the version this is tested on |
| `NODE_ENV` | `production` | secure cookies; no reset links in logs |
| `HOST` | `0.0.0.0` | listen on the host's network interface |
| `SM_TRUST_PROXY` | `1` | **required on Render**: the host's HTTPS proxy is in front. Unset, every visitor shows one IP address, audit and sign-in history are useless and attempt limits are shared by all users (the server logs a warning and Settings shows one) |
| `DATABASE_URL` | your PostgreSQL address | where all records are stored |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | from your Supabase project | where uploaded photos and documents are stored |
| `SM_SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | from your MSG91 account (DLT-approved OTP template) | **required in production**: login codes for the driver and mechanic apps are sent by SMS; without them the server refuses to start |
| `SM_ALLOW_START_WITHOUT_SMS` | `1`, only until MSG91 is set up | starts without SMS: login by phone code (mechanics) is switched off, driver email login works |
| `SM_FILE_LINK_SECRET` | any long random text | signs the short-lived links the mechanic app uses for its own photos and documents |
| `FIREBASE_SERVICE_ACCOUNT` | the Firebase service-account key (JSON content or its base64 form) | optional: turns on push notifications to the driver and mechanic apps |
| `GA_MEASUREMENT_ID`, `GA_API_SECRET` | from your Google Analytics 4 data stream | optional: usage events, sent from the server without personal data |
| `SM_ADMIN_EMAIL`, `SM_ADMIN_PASSWORD`, `SM_ADMIN_NAME` | your first login | creates that Super Admin on startup if it does not exist; an existing account is never changed |

Every setting is listed with an explanation in `server/.env.example`. Locally, copy it to `server/.env`; `npm run dev` and `npm start` read that file. The startup log says where records and files are kept and whether push and analytics are on. Setup steps for Firebase and the free-plan limits are in `FREE_API_INTEGRATION_REPORT.md` at the top of the repository.

**Safe by default (no SMS or email provider is connected):**
- Login codes are never returned to the requester. The mechanic app's phone login reports "SMS is unavailable", and the old driver phone login is off. Drivers log in by email (`BREVO_API_KEY` + `MAIL_FROM`). For local testing only, `SM_DEV_RETURN_OTP=on` and `SM_DRIVER_PHONE_LOGIN=on` bring the codes back; they are ignored or must stay unset in production (`SM_DEV_RETURN_OTP` is ignored when `NODE_ENV=production`).
- Staff "Forgot password" sends nothing until an email provider exists. Reset a lost password on the server with `npm run create-admin -- --reset-password --email you@company.com` (prints a temporary password, unlocks the account, signs it out everywhere, and is recorded in the audit log). Keep at least two Super Admins.
- "Record payment" stays disabled until a Super Admin sets Settings > Platform commission. There is deliberately no default rate.
- The server sends `Content-Security-Policy` (scripts from this site only; map tiles from OpenStreetMap) and, in production, `Strict-Transport-Security`.

`PORT` is set by the host. With `DATABASE_URL` and the two Supabase values set, nothing is kept on the host itself, so restarts and redeploys lose no data and no disk is needed.

On hosts that build from a Dockerfile (for example Railway), set the root directory to `admin-dashboard` and leave the build and start commands empty: the `Dockerfile` there builds the console and starts the server, and already sets `NODE_ENV` and `HOST`. Add the other variables from the table above.

## Database and file storage

The server speaks PostgreSQL only. Which PostgreSQL it uses depends on `DATABASE_URL`:

| | Records | Uploaded files |
|---|---|---|
| Nothing set (development, tests) | embedded PostgreSQL (PGlite) in `SM_DB_PATH`, default `server/data/pg` | folder `SM_UPLOAD_DIR`, default `server/uploads` |
| `DATABASE_URL` set | that PostgreSQL database | unchanged |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set | unchanged | private Supabase Storage bucket `SUPABASE_BUCKET` (default `uploads`) |

Tables are created on startup if they are missing. **Supabase:** use the *Session pooler* connection string for `DATABASE_URL`, create a private bucket named `uploads`, and keep the service role key secret (it is only ever used by this server). Row level security is switched on for every table, so Supabase's own public data API cannot read them; this server connects as the tables' owner.

SQL is written with `?` placeholders through `getDb().prepare(sql).get/all/run(...)`, which are async (`src/db/index.js`); `tx(fn)` runs `fn` in one transaction.

## Demo data

`npm run seed:demo` generates sample customers, mechanics, requests, reviews, support tickets, simulated mechanic positions, AI assistant conversation summaries and five knowledge-base articles. **It never generates payments, refunds or settlements.** Finance records only exist when staff record them. A payment recorded against a demo request is itself marked demo and is removed by `--reset`.

- Every generated row is flagged `is_demo = 1`.
- A permanent amber banner shows in the UI while any demo rows exist.
- People are fictional, and emails use the reserved `example.com` domain.
- The script **refuses to run if real (non-demo) records exist**.
- `--reset` replaces the existing demo data.
- Simulated positions are timestamped at seed time, so they become "stale" on the map after 15 minutes, as real ones would without a live feed. Re-seed to refresh them.

Demo staff accounts all use the `@saarthimitra.demo` domain, for example `super.admin@saarthimitra.demo` and `analyst@saarthimitra.demo`. Set `SM_DEMO_PASSWORD` to choose their password; otherwise a random one is printed.

## Security model

| Concern | Implementation |
|---|---|
| Passwords | scrypt hashes with a per-user salt. Policy: 10+ characters, letters and numbers. Never stored in plain text. |
| Sessions | Random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` in production). Only its SHA-256 is stored. Without "remember me": 12 h max and 2 h idle timeout. With it: 30 days. |
| Brute force | Account locks for 15 min after 5 failed attempts, plus a per-IP throttle. Unknown emails get the same response and timing as wrong passwords. |
| CSRF | SameSite=Strict, a required `X-SM-Admin` header and an `Origin` check on every write. |
| Authorization | RBAC in `server/src/lib/rbac.js`, enforced on every API route. The UI only hides controls. |
| Privacy | Phone numbers and emails are masked in lists. Roles without customer access see masked contacts on request details. |
| Audit | Every admin action is written to `audit_logs` in the same transaction as the change. |
| Password reset | Single-use, hashed token that expires in 30 minutes. Resetting signs the account out everywhere. |
| New staff | Created by a Super Admin with a random temporary password, shown once. Until the person sets their own, the API rejects every other call (`password_change_required`). |
| Staff changes | Nobody can change their own role or status. The last active Super Admin can't be demoted or disabled. Disabling or resetting a password ends all of that person's sessions at once. |
| Integration keys | Machine-to-machine keys (`smk_…`) for inbound data. Only the SHA-256 is stored. Each key is shown once, scoped (currently only `ai.ingest`) and revocable. |
| Exports | CSV exports are permission-checked and audited. They never include contact details, and cells that look like spreadsheet formulas are neutralised. |
| Locations | Mechanic positions are shown only when the mechanic shares location, and are marked stale after 15 minutes. A registered workshop address is never presented as a live position. |

### Roles

| Role | Access |
|---|---|
| Super Admin | Everything, including staff accounts, platform settings, integration keys and the audit log |
| Operations Manager | Requests (assign, reassign, update, cancel), live tracking, block/unblock customers, read support tickets and reviews, send notifications including emergency announcements, knowledge base (edit and approve) |
| Mechanic Manager | Mechanics, verification, suspend/reactivate, categories, live tracking, reviews including flagging, read requests, knowledge base (edit) |
| Customer Support Executive | Customers (activate/deactivate), support tickets and complaints (create, assign, notes, resolve), read requests, mechanics and reviews, send non-emergency notifications, knowledge base (edit) |
| Finance Manager | Finance (view and record payments, refunds, settlements), analytics |
| Analyst | Dashboard aggregates and analytics only (no personal data) |

The full matrix is on **Team Management → Roles & Permissions**, read live from `server/src/lib/rbac.js`.

## Status

**Phase 1 (built):** login, forgot/reset password, sessions, dashboard, customers, mechanics, verification, service categories, assistance requests (assign, reassign, progress, cancel).

**Phase 2 (built):**

- **Live tracking:** a map of active requests and mechanics' shared positions (OpenStreetMap via Leaflet), polled every 30 s.
- **Customer support:** complaints and support tickets that staff log for customers, with assignment, internal notes, status workflow and resolution.
- **Reviews:** ratings overview, mechanic leaderboard, and a feedback stream with flagging. Flagged reviews leave all averages.
- **Notifications:** compose with a live audience count, emergency announcements limited by role, and history with delivery status.
- **Team management:** staff accounts, temporary passwords, roles, disable/re-enable, unlock, sign-in history, and the permissions matrix.
- **Change password** in the account menu.

**Phase 3 (built):**

- **Finance:** there is no payment gateway, so finance is a manual ledger.
  - Staff record payments against completed requests (one successful payment per request), record failed attempts, and mark refunds.
  - Commission is taken from the `commission_percent` setting. It has **no default**, so recording payments is blocked until a Super Admin sets it. Each payment keeps the rate it was recorded with.
  - *Payouts* shows each mechanic's two-way balance. It covers what SaarthiMitra owes on payments it received, and the commission a mechanic owes on cash they collected. Settlements are recorded against that balance, can't exceed it, and can be voided with a reason.
  - *Revenue* totals only recorded payments, and says how many completed requests have no payment recorded.
- **AI analytics:** volume, outcomes, languages, topics, most-asked questions and unresolved conversations, without customer identities.
  - The customer app has no assistant yet, so the page clearly shows demo data plus a "not connected" notice.
  - A real assistant can send summaries to `POST /api/integrations/ai/conversations` with an integration key (format documented under Settings → Integration keys).
- **Knowledge base:** articles have a working copy and a separate published copy.
  - Edits never change what readers see until a reviewer approves.
  - Safety-critical articles (always so for the *Vehicle safety* category) must be approved by someone other than their last editor or submitter.
  - Full revision history; archive and restore.
- **Reports & performance:** volume, completion, ratings, hour-of-day demand, and city/service breakdowns.
  - Performance shows median and 90th-percentile times to assign, arrive and complete, taken from request status history, with optional targets from Settings.
  - Analysts see mechanics anonymised.
  - Audited CSV exports.
- **Settings:** display name; platform settings (commission, service targets, support contacts) with audit; integration keys.
- **Security:** your active sessions with sign-out (one or all others), recent sign-in attempts, change password.
- **Audit logs:** search and filter by staff, action, record type and date; details view; CSV export.
- **Data export & delete** (Super Admin, *System*): pick dates (India days), a truck driver or a mechanic. *Download Excel* gives one workbook with a day-by-day sheet, every request, truck drivers and mechanics, including phone numbers. *Delete data* permanently removes the requests in view, a truck driver's account, or a mechanic's account; each needs `DELETE` typed, is audited, and never removes anything with recorded payments.

## Mobile app API

`mobile-app/` talks to `/api/v1` on this server when it runs with `EXPO_PUBLIC_LOCAL_MODE=false`. Start the server with `npm run start:lan` so phones on the same Wi-Fi can reach it (plain `npm start` listens on this computer only).

- **Truck driver app** (`src/routes/mobile/driver.js`): OTP sign-in with refresh tokens, profile, licence and truck details with private photo uploads, Emergency SOS, request tracking, cancel, confirm, rating, problem reports and in-app notifications. A registered driver is a row in `users`; an SOS is a row in `requests`; a rating is a row in `reviews`; a reported problem is a complaint in `support_tickets`.
- **Mechanic app** (`src/routes/mobile/mechanic.js`): OTP sign-in, the onboarding form, submission for verification, availability, the request feed, accepting, trip and completion reports, receipts and notices. A mechanic appears in the console when they submit the registration, with their ID proof, certificates and garage photos as documents.
- A mechanic is approved under **Verification** (one identity document is required). Only approved, available mechanics are offered requests, and only within their travel distance. A request is accepted by exactly one mechanic; the driver's phone number is shared with that mechanic only.
- **Cancel lock:** a driver can cancel a request until the assigned mechanic is within 1 km (from the position the mechanic app reports) or has marked arrival. After that the driver app shows no Cancel option and the server refuses the call, so a mechanic cannot ask the driver to cancel on arrival and pay outside the platform. The driver can still report a problem, and staff can still cancel. The distance is `CANCEL_LOCK_KM` in `src/lib/mobile.js`.
- Staff can still assign, reassign or cancel a request; the apps are told.
- App users sign in with bearer tokens of which only hashes are stored. These tokens never open the staff API.
- `npm run clear:demo` removes all demo data so only records from the apps remain.

### Still needs integration

1. **SMS for app OTPs.** The driver and mechanic apps sign in through this server (see *Mobile app API*), but no SMS provider is connected, so the code is returned to the app and shown with a notice. A phone number therefore identifies an account without proving who owns it. Set `SM_SMS_PROVIDER` once a delivery worker exists; the code is then no longer returned.
2. **Email provider** for password resets. Until one is configured, the reset link is printed to the API console (outside production only).
3. **Driver licence review.** Drivers can submit licence details and photos from the app; they are stored, but the console has no screen to review them, so they stay *Pending*.
4. **Tyre shops, chat and online payment.** No tyre shops are on the platform. A tyre request from the driver app is stored as a *Flat Tyre / Puncture* request with everything the driver entered; it is offered to nearby mechanics in the mechanic app's feed, and staff can also assign one. The driver app's messages and payments have nothing to connect to yet and are refused with a clear message. Completion reports carry the amount the mechanic charged; staff can record the payment under Finance.
5. **Push / SMS provider.** Notifications are stored in an outbox with every recipient `awaiting_provider`. Nothing is marked delivered. Set `SM_PUSH_PROVIDER` once a delivery worker exists.
6. **Customer-raised tickets.** Customers can't open tickets from the app yet, so staff log them from calls and emails. Ticket updates aren't sent to customers.
7. **Map tiles.** Tiles come from the public OpenStreetMap servers, which is fine for an internal tool with light use. For heavier use, switch to a commercial tile provider in `web/src/pages/tracking/TrackingPage.tsx`.
8. **Payment gateway.** Payments, refunds and settlements are recorded by hand, and recording one doesn't move money. A gateway (e.g. Razorpay) would post to the same `transactions` table through a webhook. Customer-facing fares in the app are still hard-coded there.
9. **AI assistant.** None exists in the customer app. The ingestion endpoint and analytics are ready, but until an assistant sends data, AI analytics shows demo data only.
10. **Knowledge base delivery.** Published articles are only visible in this console. Nothing serves them to the customer app or an assistant yet.
11. **Support contact settings** are stored but not yet sent to the customer app.
