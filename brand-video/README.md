# SaarthiMitra – Shot 11 Brand Reveal (Remotion)

The final 8-second shot of the SaarthiMitra commercial: a dark highway, orange
light trails that converge on the official logo, the brand name with a light
sweep, the tagline **"Driving Safety, Delivering Trust"** and **COMING SOON**.

| Spec | Value |
|---|---|
| Resolution | 1080 × 1920 (9:16) |
| Frame rate / length | 30 fps, 8 s, 240 frames |
| Output | MP4, H.264 video + AAC audio |
| File name | `out/SaarthiMitra_Shot_11_Brand_Reveal.mp4` |

Everything is drawn with code (React + SVG) and all sound is synthesized by a
script in this folder, so there are no stock assets, no paid APIs and no
Google Flow credits involved.

---

## 1. Install the prerequisites (Windows, PowerShell)

Open **PowerShell** (or the VS Code terminal) and check what you already have:

```powershell
node -v      # need v18 or newer (v20/v22 LTS recommended)
npm -v
git --version
ffmpeg -version   # optional, see note below
```

Install anything that is missing with `winget` (built into Windows 10/11), then
**close and reopen PowerShell** so the new commands are found:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Gyan.FFmpeg        # optional
```

> **FFmpeg note:** Remotion 4 ships its own FFmpeg, so rendering works without a
> system FFmpeg. Installing it is only useful for inspecting files yourself
> (`ffprobe`, conversions).

If PowerShell refuses to run `npm`/`npx` with *"running scripts is disabled"*, run
once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

## 2. Install the project

```powershell
cd C:\path\to\SaarthiMitra\brand-video
npm install
```

The first preview or render also downloads Remotion's headless Chrome
(about 100 MB, one time only).

Only five runtime packages are used: `remotion`, `@remotion/cli`,
`@remotion/google-fonts`, `react`, `react-dom` (+ `typescript` and React types
for type checking).

## 3. Preview in Remotion Studio

```powershell
npm run studio
```

Studio opens at http://localhost:3000. In the left sidebar you will find:

- **Shot11BrandReveal** – the shot with audio.
- **Shot11BrandReveal-SafeZones** – the same shot with Instagram Reels safe-zone
  guides (top 250 px, bottom 420 px, 60 px sides). Use it to check layout.

Scrub the timeline, or press Space to play. Props (`showSafeZones`,
`withAudio`) can be changed in the right-hand panel.

## 4. Render

```powershell
# Low-resolution preview (540 x 960) – fast, for review
npm run preview

# Final 1080 x 1920 H.264/AAC master
npm run render

# Single frame as PNG (frame 230, the end card) for checking sharpness
npm run still

# Type check
npm run typecheck
```

Outputs go to `brand-video\out\`. The final file is
`out\SaarthiMitra_Shot_11_Brand_Reveal.mp4`.

---

## Storyboard and where it lives

| Time | What happens | Component |
|---|---|---|
| 0–2 s | Night highway, perspective lane markings, drifting dust, orange light trails heading to the centre | `HighwayBackground`, `CinematicParticles`, `LightTrails` |
| 1–4 s | The logo is split vertically: the half with the blue person slides in from the left, the half with the orange person from the right. They meet as the light trails converge and the two people join hands (flash, one ring, bass impact), then the logo glides up | `LogoReveal` |
| 4–6 s | "SaarthiMitra" letters rise from blur while tracking tightens, orange light sweep, thin orange rule | `BrandTypography` |
| 6–8 s | Tagline word by word, COMING SOON, ~1 s hold | `TaglineAnimation`, `EndCard` |
| whole | Music bed, whooshes, impact, shimmer, Hindi narration | `AudioMix` |

```
brand-video/
├─ public/
│  ├─ brand/                 official logo files
│  └─ audio/
│     ├─ music/              emotional-finish.wav (synthesized)
│     ├─ sfx/                whooshes, bass impact, shimmer (synthesized)
│     └─ narration/          narration_hi.wav  ← replace with your Hindi VO
├─ scripts/
│  ├─ generate-audio.mjs     rebuilds all music/SFX from code
│  └─ prepare_logo.py        optional: JPEG logo → round transparent PNG
├─ src/
│  ├─ brand/brand.config.ts  ★ the one file to edit (logo, colours, text, fonts, audio, timing)
│  ├─ brand/fonts.ts         Google Fonts loading (Poppins, Inter)
│  ├─ lib/timeline.ts        seconds→frames, easing curves
│  ├─ lib/camera.ts          shared perspective camera (road, trails, particles)
│  ├─ components/            reusable building blocks (see table above)
│  ├─ compositions/Shot11BrandReveal.tsx
│  └─ Root.tsx               registers the compositions
└─ remotion.config.ts        H.264 + AAC, quality settings
```

All animation is a pure function of the frame number (`interpolate`, `spring`,
Remotion's seeded `random()`), so Studio and the exported MP4 always match.

---

## Replacing the logo

1. Put the new file in `public\brand\`. A **transparent PNG** (at least 1024 px)
   or SVG works best.
2. Open `src\brand\brand.config.ts` and change `logo.src` (path is relative to
   `public`). `logo.size` sets the on-screen diameter in pixels.

The logo is only ever scaled uniformly; it is never recoloured or stretched.
The current `saarthimitra-icon.png` is the official icon-only logo
(`saarthimitra-logo-icon-original.jpg`) cropped to its circle so the corners are
transparent. If you get a new JPEG of the same kind, you can repeat that crop:

```powershell
pip install pillow numpy
python scripts\prepare_logo.py C:\path\to\new-logo.jpg public\brand\saarthimitra-icon.png
```

The handshake reveal uses four pieces cut from that PNG (in `public\brand\split\`):
the left and right halves of the badge, the blue person and the orange person.
After changing the logo, rebuild them:

```powershell
python scripts\prepare_logo_split.py public\brand\saarthimitra-icon.png public\brand\split
```

The script also fills in the short piece of the blue person's forearm that the
orange hand covers in the logo, so the blue hand isn't floating while the halves
are apart. The `BRIDGE` points in the script are for the current logo; a
different logo needs new points (or none). Once the halves meet, the video
switches to the untouched original logo.

> For the sharpest result, ask your designer for the logo as SVG or a 2048 px
> PNG; the supplied JPEG has slight compression softness at large sizes.

## Replacing the Hindi narration

Narration line: **"सारथी मित्र... हर सफर में साथ निभाने का एक नया संकल्प।"**

`public\audio\narration\narration_hi.wav` is currently **5 seconds of silence**
(a placeholder; there is no approved voice asset yet).

1. Record the line with a mature, warm male voice. Aim for about 4.5–5 seconds
   so it ends before the video does (it starts at 2.6 s, the video ends at 8 s).
2. Export as WAV (48 kHz or 44.1 kHz) or MP3.
3. Save it as `public\audio\narration\narration_hi.wav` (overwrite the
   placeholder). For an MP3, save it in the same folder and change
   `audio.narration.src` in `brand.config.ts`.
4. In `brand.config.ts` set `audio.narration.isPlaceholder: false`. The music
   then ducks automatically under the voice.
5. Adjust `audio.narration.startSec` to shift the voice (e.g. `2.4` to start on
   the logo impact), and `audio.narration.volume` for level.
6. Check sync in Studio, then render.

`npm run audio` never overwrites an existing narration file.

## Changing brand colours, text, fonts and timing

Everything is in `src\brand\brand.config.ts`:

- `colors.logoBlue` / `colors.logoOrange` – sampled from the official logo and
  used for brand text accents (COMING SOON, tagline accent, rule) and for the
  dust particles.
- `colors.orange` – light trails and glow. `colors.navy` – background.
  `colors.steel` – road markings and disclosure text. `colors.white` – brand name.
- `tagline`, `taglineAccentFromWord`, `comingSoon` – on-screen copy ("Delivering Trust" is shown in logo orange).
- `disclosure` – optional small line under COMING SOON; it is empty (hidden) now. Put text in it to show it again.
- `fonts` – font names for reference; actual loading is in `src\brand\fonts.ts`
  (swap the `@remotion/google-fonts/<Font>` import to change a font).
- `timing` – when each beat starts (seconds); `halvesEnter` and `convergeAt` control the handshake. Light trails, SFX and
  animations all follow these cues.
- `layout` – vertical positions and safe-zone margins.
- `video.durationSec` – total length.

## Regenerating the music and sound effects

```powershell
npm run audio
```

Rewrites `public\audio\music\` and `public\audio\sfx\` from
`scripts\generate-audio.mjs` (pure Node.js, no packages). Change the chord list,
motif or filter values there to taste.

## Reusing the reveal in future ads

- **Same end card on a new ad:** in another composition, import the pieces and
  stack them:

  ```tsx
  import {HighwayBackground} from './components/HighwayBackground';
  import {LogoReveal} from './components/LogoReveal';
  import {BrandTypography} from './components/BrandTypography';
  import {TaglineAnimation} from './components/TaglineAnimation';
  import {EndCard} from './components/EndCard';
  ```

  `BrandTypography`, `TaglineAnimation` and `EndCard` accept props (`text`,
  `start`, `y`, …) so a campaign can use other copy or timing without touching
  the components.
- **Append to live footage:** in a parent composition, place your Google Flow
  clips first and `<Sequence from={...}><Shot11BrandReveal showSafeZones={false} withAudio /></Sequence>` at the end.
- **Other aspect ratios:** add another `<Composition>` in `src\Root.tsx` with
  e.g. `width={1080} height={1080}` and adjust `layout` values.
- **New shot length:** change `video.durationSec` and the `timing` cues.

---

## Audio licensing

All music and SFX (`whoosh-in`, `whoosh-converge`, `whoosh-soft`,
`bass-impact`, `light-sweep-shimmer`, `emotional-finish`) are generated from
scratch by `scripts/generate-audio.mjs` (oscillators, filtered noise and a
simple reverb). No samples or third-party recordings are used, so the files are
original work of this project and free to use commercially.

## Reference tools review

| Tool | Decision |
|---|---|
| **Remotion** (`remotion-dev/remotion`) | Used as the video engine. Its licence is free for individuals and for companies with up to 3 employees; larger companies need a Remotion company licence (see remotion.dev/license). Check this before commercial release once SaarthiMitra grows past 3 people. |
| **GSAP** | Not used. Remotion's own `interpolate`, `spring` and `Easing` cover every animation here deterministically, and GSAP's timeline would need extra glue to stay frame-accurate during rendering. |
| **prompt-motion.com** | Reviewed as inspiration only; no code or assets used. |
| **lemo-opuscar, flick, fframes** | Not used. No code copied, so they add no licence or security exposure. fframes is a separate Rust renderer and would replace Remotion rather than add to it. |

Fonts: **Poppins** and **Inter** from Google Fonts, both under the SIL Open Font
License (free for commercial use). They are downloaded when Studio/render runs,
so an internet connection is needed the first time.

## Checks done before hand-off

- Type check passes (`npm run typecheck`).
- Rendered the 540×960 preview (240 frames, 30 fps, H.264 + AAC) and full-resolution 1080×1920 stills of the end card.
- Logo has no filter or transform other than uniform scale once settled (sharp).
- All text and the logo sit inside the Instagram safe zone (see the
  *SafeZones* composition).
- No overlapping elements: the logo finishes moving up before the name starts.
- Integrated loudness of the mix ≈ −16 LUFS (placeholder narration is silent).
