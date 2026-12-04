# SaarthiMitra

Road-side help for truck drivers and mechanics.

| Folder | What it is | How to run |
|---|---|---|
| `mobile-app/` | One mobile app: welcome page, then Truck Driver or Mechanic | `cd mobile-app && npm install && npx expo start` |
| `admin-dashboard/` | Admin console for the team (web app with its own server) | see `admin-dashboard/README.md` |

In the mobile app the welcome page opens first. The user picks **Truck Driver** or **Mechanics** and goes to that dashboard. The admin dashboard is for staff only, so it is not on the welcome page. It runs in a browser on its own.
