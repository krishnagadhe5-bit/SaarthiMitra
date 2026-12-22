# SaarthiMitra mobile app (combined)

One Expo app (SDK 58, Expo Router, TypeScript) that holds the welcome page, the truck driver app and the mechanic app.

## Flow

1. Splash animation, then the **Welcome** page.
2. **Get Started** opens **Select Your Role**.
3. **Truck Driver** + Continue opens the truck driver app. **Mechanics** + Continue opens the mechanic app.

Each app keeps its own login, data and navigation, so a driver account and a mechanic account never mix.

## Run it

```bash
cd mobile-app
npm install
npx expo start
```

Scan the QR code with **Expo Go** on an Android phone on the same Wi-Fi. If the phone cannot connect, use `npm run tunnel`.

The app is made for Android phones. `npm run web` (a browser version, for quick checks only) needs the browser package, which is not installed by default: run `npx expo install react-native-web` once first. Maps, camera and notifications do not work in the browser.

## Where each part lives

| Part | Folder | Route |
|---|---|---|
| Welcome page (splash, welcome, role choice) | `src/welcome/` | `/`, `/welcome`, `/choose-role` |
| Truck driver app | `src/driver/` (entry: `DriverApp.tsx`) | `/driver` |
| Mechanic app screens | `src/app/mechanic/` | `/mechanic/...` |
| Mechanic app shared code | `src/mechanic/` | |
| Route files that join everything | `src/app/_layout.tsx`, `index.tsx`, `welcome.tsx`, `choose-role.tsx`, `driver.tsx` | |

Images: `assets/welcome/`, `assets/driver/`, `assets/mechanic/`. App icon and splash are in `assets/`.

The truck driver app uses React Navigation inside its own screen, and the mechanic app uses Expo Router. Both work together because the driver app runs as one self-contained screen at `/driver`.

Each app's own notes are in `src/driver/README.md` and `src/mechanic/README.md`. They were written before the move, so read their paths like this: driver `src/...` is now `src/driver/...` and `scripts/...` is now `scripts/driver/...`; mechanic `src/app/...` is now `src/app/mechanic/...` and other `src/...` is now `src/mechanic/...`.

## Checks

```bash
npm run typecheck      # TypeScript
npm run lint           # ESLint
npm run test:local     # truck driver local-mode tests
npm run test:i18n      # truck driver Hindi / Marathi tables
npm run test:counter
```

## Settings

Copy `.env.example` to `.env.local` for the truck driver keys (maps, routing, tolls).

`EXPO_PUBLIC_LOCAL_MODE` switches the whole app between two modes:

- `true` (default): local mode. Both apps keep their data on the phone. The mechanic app shows labelled demo requests and the "demo admin" controls (`DEMO_MODE` in `src/mechanic/config.ts` follows this switch).
- `false`: connected. Both apps use the backend in `admin-dashboard/server` (`/api/v1`), and their data shows in the admin dashboard. See the root `README.md` for the steps.

In connected mode the driver app still looks up nearby mechanics, tyre shops and food places on the phone (`isPhonePath` in `src/driver/local/server.ts`). The mechanic app's two data layers are `src/mechanic/lib/api.local.ts` and `src/mechanic/lib/api.remote.ts`; screens only import `src/mechanic/lib/api.ts`.
