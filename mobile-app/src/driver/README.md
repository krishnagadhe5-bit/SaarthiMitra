# SaarthiMitra – Truck Driver App

A mobile app for truck drivers on Indian highways: emergency SOS, tyre help, nearby mechanics,
dhabas and food stops, journey and route info, fuel and FASTag logs, live-location sharing,
safety reminders and a simple assistant. Available in English, हिंदी and मराठी.

Built with **React Native + Expo (SDK 58)** and **TypeScript**.

## Requirements
- Node.js 22.5 or newer
- An Android phone with **Expo Go**, on the same Wi-Fi as your computer

## Run it
```bash
npm install
npx expo start
```
Scan the QR code with Expo Go.

The app runs in **local mode** by default (`EXPO_PUBLIC_LOCAL_MODE=true`): no SaarthiMitra server is
needed. Profile, trucks and logs are stored on the phone, and nearby mechanics, tyre shops and food
places come from OpenStreetMap.

## What is real and what is not connected yet
**Works now**
- Language switch (English / Hindi / Marathi), saved on the phone.
- India (+91) login and registration; profile, licence, trucks and photos stored on the phone.
- GPS location, or a place chosen by name if GPS is denied.
- Nearby mechanics, tyre shops and food from OpenStreetMap, sorted by distance (5 / 10 / 20 / 50 km),
  with map, call and directions. These are not verified by SaarthiMitra and carry no ratings or prices.
- Fuel log, FASTag balance and journey logs typed by the driver and stored on the phone.

**Not connected yet (the app says so; nothing is faked)**
- **OTP:** no SMS service yet, so a dummy OTP `123456` is accepted and the screen says so.
- **SOS / tyre / mechanic requests:** no service network yet. Requests are saved on the phone as
  "Not sent" with retry, SMS and discard options. For a real emergency the app offers 112.
- Truck routing, toll plaza data, map tiles in a built app and live-location sharing need your own keys or
  services (below). Food Nearby uses OpenStreetMap and needs no key.

## Configuration
Copy `.env.example` to `.env.local` (git-ignored) and fill in only what you need, then restart
`npx expo start`.

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_LOCAL_MODE` | `true` (default) runs without a server. Set `false` only when a backend exists. |
| `EXPO_PUBLIC_API_URL` | Backend base URL, e.g. `http://192.168.1.20:4000/api/v1` |
| `EXPO_PUBLIC_SOS_SMS_NUMBER` | Number that receives SOS by SMS when there is no internet |
| `EXPO_PUBLIC_OVERPASS_URL` | Optional own Overpass server(s) for nearby places; empty = free public servers |
| `EXPO_PUBLIC_HERE_API_KEY` / `EXPO_PUBLIC_ROUTING_PROXY_URL` | Truck routing (HERE Routing v8, truck mode) |
| `EXPO_PUBLIC_TOLL_DATA_PROVIDER` / `EXPO_PUBLIC_TOLL_PROXY_URL` | Upcoming toll plaza (`here` or `proxy`; off by default) |
| `EXPO_PUBLIC_LIVE_SHARE_API_URL` | Live-location sharing service |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Map tiles in a development/production build (read at build time) |

Every `EXPO_PUBLIC_*` value is compiled into the app and can be extracted. Never use an unrestricted
key: restrict each key to this Android app and to its single API, or use your own proxy that keeps the
key on a server.

## Checks
```bash
npx tsc --noEmit          # TypeScript
npx expo lint             # ESLint
npm run test:local        # local mode: login, profile, trucks, places, requests refused honestly
npm run test:i18n         # Hindi / Marathi phrase tables
```
To translate new text, write it in English and add it to `src/i18n/phrases.*.ts`;
`node scripts/missing-phrases.js` lists phrases without a translation.

## Project structure
```
App.tsx, index.ts      app entry
src/screens/           screens (dashboard, SOS, tyre, mechanics, food, logs, profile, ...)
src/components/        shared UI (dashboard cards, maps, pickers, ...)
src/navigation/        stack and tab navigation
src/local/             local mode: answers API calls on the phone
src/api/               API client for a future backend
src/routing/, src/tolls/, src/sharing/   truck routing, toll data, live sharing clients
src/i18n/              English, Hindi and Marathi phrase tables
assets/                icons, logo and dashboard images (see assets/images/dashboard/CREDITS.md)
scripts/               self-tests and translation helpers
```

## Building an APK
Uses EAS (`eas.json` has development, preview and production profiles):
```bash
npx eas-cli@latest build --profile preview --platform android
```

## Known limitations
- The assistant is rule-based and never invents request status.
- Safety alerts and rest reminders run only while the app is open.
- Offline: an unsent SOS stays on the phone as **NOT SENT**, is retried automatically and can be sent by SMS.
