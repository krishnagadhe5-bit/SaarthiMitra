# SaarthiMitra mechanic app: test report

- **Tested on:** 11 December 2026
- **Code version:** `main` at `bd4bb90`
- **Where:** web build on localhost, in a scratch copy of the code, with a throwaway server and database

## Result

Registration, verification and the job flow work in both modes (on-phone storage and connected to a server). **12 problems** were found: 9 affect the phone app too, 3 appear only in the browser.

## What works

- **Sign-up:** OTP, all six registration steps and their field checks, "Save and finish later" and resume, review and submit.
- **Verification:** pending, rejected with a note, resubmit, approved. "Ask for more info" works in phone-storage mode.
- **Requests:** go on/off duty, travel range, request list and details, accept, tyre requests.
- **Job:** "Travelling" and "Arrived" detected from GPS (tested with a simulated position), manual arrival, the driver's cancel lock within 1 km, spare-part note, completion report with itemised charges, receipt preview.
- **Other:** job history, notifications, profile editing, settings, help, logout and login.

## Problems that affect the phone app too

| # | Problem | Mode | Severity |
|---|---|---|---|
| 1 | After the driver cancels, the mechanic's job screen does not say so. It still shows an active job with Contact driver and Navigate buttons, even after reopening it. Only a notification mentions the cancellation. The screen treats everything except "completed" as active (`mobile-app/src/app/mechanic/job/[id].tsx`). | Connected | High |
| 2 | An approved mechanic can change name, garage or ID type and sees "Profile updated", but staff and drivers keep the old details. A driver was still shown "Suresh Jadhav (Jadhav Garage)" after the mechanic changed both. The new ID is not sent for review (`admin-dashboard/server/src/routes/mobile/mechanic.js`). | Connected | High |
| 3 | A finished job stays "Awaiting driver payment" and earnings stay ₹0, even after the driver confirms and rates it. It changes only if staff record the payment. The job screen still says the driver "will complete the payment and leave a rating" after a 5/5 rating, and the help text says the driver pays through the flow. | Connected | High |
| 4 | When GPS gives no address, the breakdown location shows the driver's home city ("Pune" for a truck near Satara). Same cause as driver report #2. | Connected | High |
| 5 | The Spare Parts tab and "Find shops" never show any shop, because no shop directory exists on the server. | Connected | Medium |
| 6 | Settings offers "SMS alerts" and "Email updates", but no SMS or mechanic email sending is connected. | Both | Medium |
| 7 | A request without a truck shows an empty "Truck ·" line. | Connected | Low |
| 8 | Money with one decimal shows as ₹2,001.1 instead of ₹2,001.10 on the dashboard and job history. | Both | Low |
| 9 | The UPI ID field accepts any text ("notaupi" was saved). | Both | Low |

## Browser-only problems

| # | Problem |
|---|---|
| 10 | In phone-storage mode, registration and login are impossible: "setValueWithKeyAsync is not a function". The account is saved, so a retry says "already registered" (`mobile-app/src/mechanic/lib/api.local.ts`). |
| 11 | "Location and camera permissions" on the Profile tab crashes with an error screen. |
| 12 | "Share PDF to driver" does nothing and shows no message. |

The map in `mobile-app/src/mechanic/components/LocationPicker.tsx` also crashes the whole app in a browser (driver report #8).

## Automated checks

The server tests (54 of 54, including the mechanic flows) and the type check passed in the driver round on the same code. There are no automated tests for the mechanic screens. Lint reports errors in `mobile-app/src/mechanic/context/Auth.tsx` and warnings elsewhere.

## Changes made to the scratch copy only

Map replaced by a GPS button, browser storage in place of secure storage for phone-storage mode, simulated GPS, and a browser-access (CORS) setting on the server. Driver requests and staff approval were done by script. Most button presses were triggered by script.

## Not tested

- **Needs a real phone:** the map pin, camera, real GPS, calls, WhatsApp, PDF sharing, push notifications, alert sound, Android back button.
- **Needs the admin console:** account suspension and staff recording a payment (covered next, in the admin round).
- **Skipped:** offline behaviour, two mechanics accepting at once on screen (covered by server tests).
