# SaarthiMitra driver app: test report

- **Tested on:** 11 December 2026
- **Code version:** `main` at `bd4bb90`
- **Where:** web build on localhost, in a scratch copy of the code, with a throwaway server and database

## Result

The main flows work in both modes (on-phone storage and connected to a server). **12 problems** were found: 7 affect the phone app too, 5 appear only in the browser.

## What works

- **Account:** registration, code login, wrong-code handling, logout, Delete Account.
- **Setup and profile:** driver details, licence and photos, trucks, all profile menu items.
- **Emergency:** SOS and tyre requests. Without a server they are marked "Not sent", with retry and discard.
- **Request tracking:** sent → accepted → arrived → completed → confirm → rating, plus notifications, history, cancel and duplicate-SOS blocking.
- **Other:** fuel log, journey log, safety timer, nearby places lists (with fake places), language switch.

## Automated checks

| Check | Result |
|---|---|
| Server tests | 54 of 54 passed |
| Driver local-mode tests | 78 of 78 passed |
| Translation tests | 6 of 6 passed |
| Counter tests | 6 of 6 passed |
| Type check | Passed |
| Lint | 13 problems (4 errors, 9 warnings) |

## Problems that affect the phone app too

Seen in the browser; the cause is in code the phone also runs.

| # | Problem | Severity |
|---|---|---|
| 1 | After logout, the previous driver's "SOS/Tyre Request Not Sent" banner still shows to the next person who logs in on that phone. The saved data is deleted; the screen is not refreshed. | High |
| 2 | If GPS gives no address, the server uses the driver's home city. The test mechanic saw "Pune" for a truck whose GPS was near Satara (`admin-dashboard/server/src/routes/mobile/driver.js:690`). | High |
| 3 | The "Messages" button on a request always fails with "Messages are not connected", although the screen says messages are saved. | Medium |
| 4 | Tyre requests show "Shop responses (0/0)" and "Nearby shops notified", and the Assistant says shops will reply with prices. Tyre shops are not connected. | Medium |
| 5 | The Assistant matches parts of words: "what is the weather" gets a food answer, because "weather" contains "eat" (`mobile-app/src/driver/services/assistant.ts`). | Medium |
| 6 | Food, Journey and Live Location show drivers developer text such as "Set EXPO_PUBLIC_HERE_API_KEY" when those keys are not set. | Medium |
| 7 | In Hindi and Marathi some labels stay in English: Full name, Email Address, Address, State, City, Starting location, Destination, FASTag "Coming soon" text. | Low |

## Browser-only problems

| # | Problem |
|---|---|
| 8 | The whole app crashes on opening: `mobile-app/src/mechanic/components/LocationPicker.tsx` has no browser version of the map. |
| 9 | "Phone settings" in Settings crashes with an error screen. |
| 10 | State and City suggestions never appear, because the field loses focus. Typing the full state name still works. |
| 11 | Popups with three choices show only OK/Cancel, so "Send by SMS" and "Find Mechanic" cannot be chosen. |
| 12 | Typing a place name never finds it, so manual location, route planner and starting a journey do not work. |

## Changes made to the scratch copy only

Placeholder map, fake GPS, fake place lookup, fake nearby places, and a browser-access (CORS) setting on the server. Most button presses were triggered by script, with mouse clicks used to confirm the field problems.

## Not tested

- **Needs a real phone:** camera, GPS, calls, SMS, share menu, push notifications, maps, secure login storage.
- **Needs a working service or keys:** real nearby places (OpenStreetMap was overloaded), truck routes, live location sharing.
- **Skipped:** offline behaviour.

## To confirm

FASTag balance, Recharge and Toll screens exist in the code, but no button opens them. This looks intentional.
