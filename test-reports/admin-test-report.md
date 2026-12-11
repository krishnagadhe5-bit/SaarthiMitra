# SaarthiMitra admin dashboard: test report

- **Tested on:** 11 December 2026
- **Live site:** https://saarthimitra-admin.onrender.com, view only (requests that could change data were blocked in the browser)
- **Data-changing actions:** tested on a local copy of `main` at `bd4bb90` with fake records

## Result

The dashboard works: all pages load on the live site with no failed requests or console errors, and the actions tested on the local copy behaved correctly. The serious problems are in server settings and the mobile sign-in flow.

## Serious problems (live deployment)

| # | Problem | Severity |
|---|---|---|
| 1 | **Mechanic accounts can be taken over.** No SMS service is connected, so the server sends the login code back to whoever asks for it (`server/src/lib/mobile.js`, `routes/mobile/mechanic.js`). The live setting reports "no SMS provider connected". Anyone who knows a mechanic's mobile number can sign in as them. The old driver phone login does the same unless `SM_DRIVER_PHONE_LOGIN=off` is set. Not tried against real accounts. | Critical |
| 2 | **All visitors look like one address.** Every session on the live site shows IP 127.0.0.1, which suggests `SM_TRUST_PROXY=1` is not set on the host. Audit and sign-in history addresses are useless, and the per-address attempt limits (sign-in and code requests) are shared by all users, so heavy use or one abuser can block everyone. | High |
| 3 | **No payment can be recorded.** Platform commission is not set, so "Record payment" is disabled. This is why finished jobs stay unpaid in the mechanic app. | High |
| 4 | **"Forgot password" sends nothing.** No reset email is sent for staff accounts, and there is only one staff account. If its password is lost, nobody can get in through the site. | Medium |

## Other findings

| # | Problem | Severity |
|---|---|---|
| 5 | Request timelines repeat "On the Way" and "Arrived" (3 of 15 live requests). | Low |
| 6 | Pending requests had no mechanic for up to 3 days. Nothing escalates them. | Operational |
| 7 | The AI Analytics page says the customer app has no assistant, but the driver app has one. | Low |
| 8 | Raw codes such as `OPEN_BODY` and `DIESEL` show on the driver verification page. | Low |
| 9 | The live site sends no Strict-Transport-Security or Content-Security-Policy header. | Low |
| 10 | Each filter or page request takes about 1.5 seconds on the live site. | Low |
| 11 | Support tickets are not shown to the driver; resolving one does not notify them. | Low |

## What works

**Live, view only:** all menu pages; customer, mechanic, request, complaint, staff and driver-document detail pages; request filters, search and date range; verification tabs; global search; tracking map; reports; audit logs; phone-width layout.

**Local copy, actions:** commission setting with confirmation and limits; record payment; settlement with over-payment blocked; refund with balance adjustment; mechanic start review, reject, approve, suspend, reactivate; customer deactivate, activate, block, unblock; assign mechanic, update progress, cancel request; tickets and complaints (create, note, assign, priority, status); review flag and unflag; notification to outbox; add and disable staff; integration key create and revoke; knowledge-base draft and two-person approval; Excel and CSV exports; delete requests (keeps paid ones); wrong-password and weak-password checks; lockout after 5 failed sign-ins; role restrictions (support role blocked from finance, staff and data).

## Not tested

- Real push, email or SMS delivery.
- Opening uploaded documents on the live site (it is recorded in the audit log).
- Any change to live data.
- Password reset from a link, and all roles other than Super Admin and Customer Support.
