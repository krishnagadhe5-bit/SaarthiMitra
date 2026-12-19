# SaarthiMitra Mechanic App (Android, Expo)

Native React Native app (Expo SDK 58, Expo Router, TypeScript) for individual mechanics:
registration and onboarding, verification status, dashboard, emergency requests, job management,
spare-parts lookup, history, profile and settings. It is the mobile version of the web prototype in the parent folder.

## Run it on your Android phone with Expo Go

1. On the phone, install **Expo Go** from the Google Play Store.
2. Connect the phone and this computer to the **same Wi-Fi**.
3. In a terminal:

   ```powershell
   cd C:\Users\Dell\Saarthimitra11\mobile
   npm install
   npx expo start
   ```

4. A **QR code** appears in the terminal. Open Expo Go, tap **Scan QR code** and scan it.
   The app loads and you start on the Welcome screen.

### If the phone cannot connect
- Windows may ask to allow Node.js through the firewall on **Private networks**. Click Allow.
- Corporate/guest Wi-Fi often blocks device-to-device traffic. Use tunnel mode instead:

  ```powershell
  npm run tunnel
  ```

  (`npm run lan` forces LAN mode. Tunnel is slower but works across networks.)
- Still stuck: `npx expo start --clear`, and make sure Expo Go is the latest version.

## Try the whole flow
1. **Register as a New Mechanic**: step 1 verifies your email address with a 6-digit code (in local mode the demo code is shown on screen; connected, Supabase emails it, the same as the driver app). You log in with that email; the mobile number is your contact number. Camera and GPS permissions are requested only when you tap the related button. Progress is saved after every step and also as a local draft (AsyncStorage), so you can close the app and continue.
2. **Submit** and you land on *Verification status* (Pending). Use the dashed *demo admin* card to Approve, Ask for info or Reject.
3. After approval, switch **Available** on the dashboard. Four requests labelled **DEMO** appear (one is outside your radius). Accept one, move it through each status, use Spare Parts, then submit the completion report.
4. Use the dashed *demo driver* card on the finished job to simulate payment and a rating. Completion and payment are tracked separately.

## Structure
```
src/app/              Expo Router screens
  _layout.tsx           providers, navigation stack, role/status gate
  welcome|login|register.tsx
  (app)/                bottom tabs: Home, Requests, Jobs, Parts, More
  request/[id].tsx  job/[id].tsx  history.tsx  profile.tsx  settings.tsx  status.tsx
src/components/       UI kit (ui.tsx), photo picker, map LocationPicker, summaries, cards
src/onboarding/       the five form steps
src/lib/api.ts        the ONLY data layer (AsyncStorage + SecureStore today, REST later)
src/lib/validation.ts shared validators
src/lib/push.ts       push notification architecture (see below)
src/config.ts         DEMO_MODE (set to false for real use)
```

## Rules enforced (api.ts + navigation gate; the backend must enforce them again)
- All calls are scoped to the signed-in mechanic; only approved mechanics can see/accept requests, go Available or search shops.
- A request is accepted by exactly one mechanic (writes are serialised); jobs are readable/updatable only by their assignee.
- Job statuses move forward in order; "Waiting for Spare Parts" is optional.
- Demo requests/shops are labelled DEMO and visible only to one mechanic. Tyre Burst is a separate module and never appears here.

## Native features
- **Camera and gallery:** `expo-image-picker`; photos are resized with `expo-image-manipulator` before saving.
- **GPS and map:** `expo-location` + `react-native-maps` (tap or drag the pin). Denied permission shows a clear message and the manual-pin fallback.
- **Dialer:** driver and shop numbers open the phone dialer (`tel:`); also WhatsApp and Google Maps directions.
- **Push:** `src/lib/push.ts` documents and implements the flow (permission only when the user turns on App notifications, token registration, tap routing to `/mechanic/request/<id>`). Android Expo Go cannot receive remote push, so it explains this and works in an installed build.

## Before going live
This build has no server, so it is a functional prototype, not production security.
- Replace `src/lib/api.ts` with HTTP calls. Passwords, OTP and sessions must be handled server-side (SMS provider, proper password hashing, short-lived tokens). The hashing/OTP here only mimic the flow.
- Re-enforce every rule above on the backend. Upload photos to private object storage instead of keeping data URIs on the phone.
- Replace 15-second polling with push/WebSocket. Replace sample shops with the registered-shop directory.
- Set `DEMO_MODE = false` in `src/config.ts`.

## Building an APK later (EAS Build)
`eas.json` is ready (profiles: `development`, `preview` = installable APK, `production` = app bundle).

```powershell
npm install -g eas-cli
eas login
eas init                      # links the project, writes extra.eas.projectId into app.json
eas build -p android --profile preview
```

Before a real build:
- Maps: for the installed app (not Expo Go) add a Google Maps API key in `app.json` under `expo.android.config.googleMaps.apiKey`.
- Push: add Firebase (FCM) credentials via `eas credentials`.
- Replace the placeholder icon/splash in `assets/` with the final SaarthiMitra artwork. The Android package is `com.saarthimitra.mechanic`.
