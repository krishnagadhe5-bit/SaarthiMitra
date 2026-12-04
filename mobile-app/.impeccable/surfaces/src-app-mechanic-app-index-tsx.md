---
version: 1
slug: "src-app-app-index-tsx"
primary_target: "src/app/(app)/index.tsx"
related_targets: ["src/app/(app)/_layout.tsx"]
---

# Dashboard (Home tab)

Scope: `mobile/src/app/(app)/index.tsx` and the five-tab bar in `mobile/src/app/(app)/_layout.tsx`. Mode: Operate (Android native, Material 3 structure, brand through theming).

Audience: a verified mechanic, outdoors in daylight on a budget Android phone, glancing between tasks. Job: know at a glance whether drivers need help, what work is in hand, and how the day is paying.

Confirmed decisions (2026-12-03):
- Off duty: the emergency slot becomes a "You're off duty" panel with a Go Available action; active jobs move up.
- Earnings: always visible, paid total plus an "awaiting payment" secondary line.
- Palette pinned: Soft Cloud White ground, Saarthi Blue brand, Saarthi Orange emergency and highlights, green only for availability, success and completion.
- No invented data or backend behaviour; demo data stays labelled DEMO.

## Direction contract

THESIS: A dispatch console, not an admin dashboard. The screen is a ranked answer to "who needs me, what am I doing, how am I doing", and it refuses the category default of six equal stat tiles under a greeting.

OWN-WORLD: Saarthi Blue duty band edge-to-edge under the status bar, holding identity and the on/off-duty control. A white dispatch panel overlaps the band's lower edge, the only element lit with Saarthi Orange, and carries a slow live pulse. Below it are flat bordered panels on cloud white, never nested cards. Truck registrations are drawn as white number-plate tokens. Numerals are tabular. The activity list is an unboxed timeline with a hairline spine.

STORY: The mechanic sees duty state and nearby demand first, taps View requests, checks the jobs in hand by plate and status, and scans pay and rating. They leave knowing the next action.

FIRST VIEWPORT: At 360x740 dp, the blue band holds the greeting, the avatar (opens the profile) and the duty row with a switch. The dispatch panel shows the request count at 44sp, the nearest distance, the breakdown type, and a full-width orange View requests button. All of it sits above the fold, followed by the work strip (New, Accepted, Active).

FORM: Ranked single column. seed: none (pinned), "Give this section the highest visual priority", "Avoid repetitive, oversized white cards".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
