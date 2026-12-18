# SaarthiMitra

Road-side help for truck drivers and mechanics.

| Folder | What it is | How to run |
|---|---|---|
| `mobile-app/` | One mobile app: welcome page, then Truck Driver or Mechanic | `cd mobile-app && npm install && npx expo start` |
| `admin-dashboard/` | Admin console for the team (web app with its own server) | see `admin-dashboard/README.md` |
| `brand-video/` | Remotion project for the ad's Shot 11 brand story (15 s, 1080×1920; 8 s reveal kept as backup) | see `brand-video/README.md` |

In the mobile app the welcome page opens first. The user picks **Truck Driver** or **Mechanics** and goes to that dashboard. The admin dashboard is for staff only, so it is not on the welcome page. It runs in a browser on its own.

## Connecting the mobile app to the admin dashboard

By default the mobile app keeps everything on the phone (local mode). To make drivers, mechanics and SOS requests appear in the admin dashboard:

1. Start the server so phones on the same Wi-Fi can reach it: `cd admin-dashboard/server && npm run start:lan` (allow Node.js through the Windows firewall on private networks if asked).
2. Start the admin console: `cd admin-dashboard/web && npm run dev`, then open http://localhost:5174.
3. In `mobile-app/`, create `.env.local` with the line `EXPO_PUBLIC_LOCAL_MODE=false`, then run `npx expo start --clear`.

The app finds the server by itself: it uses the computer that runs `npx expo start`, port 4000. Set `EXPO_PUBLIC_API_URL` only for a server somewhere else.

What then happens:

- A driver who registers in the app appears under **All Users**. An Emergency SOS appears under **All Requests** as *Pending*.
- A mechanic who submits the registration appears under **Verification**. After staff approve it, the mechanic can go Available, sees SOS requests within their travel distance, and accepts one.
- Accepting, travelling, arriving and the completion report (with the amount charged) are added to the request's timeline. The driver's rating appears under **Reviews**, and problems reported from the app under **Complaints**.

Not connected yet: SMS for OTP (the code is shown on screen with a notice), online payment (the driver pays the mechanic directly), tyre shops (a tyre request goes to nearby mechanics, and the SaarthiMitra team can also assign one from **All Requests**), chat, and "Request this mechanic" for places listed from OpenStreetMap. The app says so in each of these places.
