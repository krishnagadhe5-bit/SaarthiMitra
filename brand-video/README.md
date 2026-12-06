# SaarthiMitra – Shot 11 Brand Story (Remotion)

**Main shot (v2): "From Breakdown to Brotherhood", 15 seconds.** A truck breaks
down on a dark highway, the driver (blue) asks for help on his phone, a
location signal travels down the road to the mechanic (orange), who picks up
his toolbox, walks over and fixes the truck. The headlights come back on, the
driver says thank you, they shake hands, and that handshake becomes the
official SaarthiMitra logo while the highway curves round them into the logo's
ring. Then the brand name, the tagline **"Driving Safety, Delivering Trust"** and a
~3 s hold. No dialogue is needed to follow it.

| Spec | Value |
|---|---|
| Resolution | 1080 × 1920 (9:16) |
| Frame rate / length | 30 fps, 15 s, 450 frames |
| Output | MP4, H.264 video + AAC audio |
| File name | `out/SaarthiMitra_Shot_11_Brand_Story.mp4` |
| Composition | `Shot11BrandStory` (plus `Shot11BrandStory-SafeZones`) |

**Backup (v1):** the earlier 8-second character-to-logo reveal is kept untouched
as the `Shot11BrandReveal` composition (`npm run render:backup`,
output `out/SaarthiMitra_Shot_11_Brand_Reveal.mp4`). The sections further down
titled *Storyboard*, *Changing … timing* describe that v1 shot.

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
# Low-resolution preview (540 x 960) of the 15 s story – fast, for review
npm run preview

# Final 1080 x 1920 H.264/AAC master of the 15 s story
npm run render

# Single frame as PNG (frame 420, the final hold) for checking sharpness
npm run still

# Backup: the earlier 8 s character reveal
npm run preview:backup
npm run render:backup

# Type check
npm run typecheck
```

Outputs go to `brand-video\out\`. The final file is
`out\SaarthiMitra_Shot_11_Brand_Story.mp4` (backup:
`out\SaarthiMitra_Shot_11_Brand_Reveal.mp4`).

---

## The 15-second story (v2) and where it lives

| Time | Beat | Where |
|---|---|---|
| 0–1.8 s | Truck cruises along the night highway, engine sputters, truck coasts to a stop, hazard lights blink | `src/story/Truck.tsx`, `StoryScene.tsx` |
| 2.0–3.0 s | Door opens, driver (blue) steps down, looks worried (head drops, hand to head) | `StoryScene.tsx` (`driver` script) |
| 3.2–4.5 s | Driver raises his phone and taps; a dashed orange location signal runs along the road to the mechanic; request bubble pops up | `src/story/Props.tsx` (`Phone`, `Signal`, `RequestBubble`) |
| 4.5–6.9 s | Mechanic (orange) bends, picks up the toolbox and walks in from the right with a natural walk cycle | `StoryScene.tsx` (`mechanic` script), `storyRig.tsx` |
| 7.1–8.2 s | Toolbox down, three wrench strokes on the grille, engine restarts and the headlights come on | `Wrench`, `Truck` |
| 8.3–9.8 s | Driver bows with hand on heart; both step in and shake hands at the centre | `storyRig.tsx` (IK arms) |
| 9.8–11.7 s | Truck, phone and toolbox fade away, camera pushes in on the handshake; bodies, heads and arms morph into the logo shapes (hands stay joined); the highway bends round them into the blue ring and the white background opens | `StoryScene.tsx` (`roadPath`), `storyRig.tsx` (flubber morph) |
| 11.65 s | The vector morph hands over to the original logo file (pixel-exact), with a gentle settle, one thin blue and orange ripple and a single light sheen | `StoryScene.tsx` |
| 11.9–12.6 s | "SaarthiMitra", then "Driving Safety, **Delivering Trust**" | `BrandTypography`, `TaglineAnimation` |
| 12.6–15 s | Hold on the final frame | |

Story files:

```
src/story/
├─ story.config.ts   ★ story copy, beat times (seconds), world layout, audio files and volumes
├─ tracks.ts         beat→frame table and keyframe helpers
├─ storyRig.tsx      the two characters (walk cycle, bend, IK arms, morph into the logo)
├─ Truck.tsx         side-view truck (door, hazards, headlights, wheels)
├─ Props.tsx         phone, pulse, location signal, request bubble, toolbox, wrench
├─ StoryScene.tsx    camera, road→ring, all beats
└─ StoryAudio.tsx    music bed + sound effects placed on the beats
src/compositions/Shot11BrandStory.tsx   the 15 s composition
```

**Retiming:** change the numbers in `story.config.ts → t` (seconds). Animation
and sound effects follow the beats automatically.

**Sound (all synthesized by `npm run audio`, files in `public\audio\sfx\story\`
and `public\audio\music\story-music.wav`):** diesel engine running, sputtering
and stalling; hazard ticks; door thuds; phone tap and send; soft two-note
notification; toolbox set down; three wrench clanks with ratchet clicks; starter
motor and engine catching as the headlights come on; whoosh, soft low impact
and shimmer for the logo reveal. The music starts dark and sparse, warms when
help is on the way, turns hopeful when the lights come on, and resolves on the
logo. Volumes are in `story.config.ts → audio.volumes` and per cue in
`StoryAudio.tsx`.

**Hindi narration:** the story is told without dialogue, so narration is off
(`story.config.ts → audio.narration.enabled: false`). To add a voice-over,
put the recording at `public\audio\narration\narration_hi.wav`, set
`enabled: true` and `startSec` (11.9 starts on the brand name).

---

## Storyboard and where it lives

| Time | What happens | Component |
|---|---|---|
| 0–1 s | Dark night highway with perspective lane markings, nothing else | `HighwayBackground` |
| 1–3 s | The blue person walks in from the left, the orange person from the right (rigged legs, arms, body bob, contact shadows), and both slow to a natural stop | `CharacterLogoReveal` |
| 3–4 s | They reach out (two-bone IK arms) and shake hands, with two gentle pumps that settle on the logo's exact hand position | `CharacterLogoReveal` |
| 4–6 s | Still holding hands, legs and the back arms fold into the bodies and the torsos morph into the traced logo silhouettes; the white background opens behind them and the blue border draws itself around them from the bottom up; the vector logo then hands over to the original logo file | `CharacterLogoReveal` |
| 6–8 s | "SaarthiMitra" letters rise from blur while tracking tightens, thin orange rule; tagline word by word; COMING SOON; ~1 s hold | `BrandTypography`, `TaglineAnimation`, `EndCard` |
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
│  ├─ prepare_logo.py        optional: JPEG logo → round transparent PNG
│  └─ trace_logo_geometry.py traces the logo into vector shapes for the morph
├─ src/
│  ├─ brand/brand.config.ts  ★ the one file to edit (logo, colours, text, fonts, audio, timing)
│  ├─ brand/fonts.ts         Google Fonts loading (Poppins, Inter)
│  ├─ brand/logo-geometry.json  traced logo: heads, bodies, hand, ring (1024 px space)
│  ├─ lib/rig.ts             skeletal animation helpers (FK limbs, two-bone IK)
│  ├─ lib/timeline.ts        seconds→frames, easing curves
│  ├─ lib/camera.ts          shared perspective camera for the road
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

The character animation morphs into a vector trace of the logo
(`src\brand\logo-geometry.json`). After changing the logo, rebuild the trace:

```powershell
pip install pillow numpy opencv-python-headless
python scripts\trace_logo_geometry.py public\brand\saarthimitra-icon.png src\brand\logo-geometry.json
```

The walking rig (shoulder, hip and hand positions) is set up for the current
logo in `src\components\CharacterLogoReveal.tsx` (`BLUE` and `ORANGE`); a logo
with different figures needs those points adjusted. At the end of the morph the
video shows the untouched original logo file on top of the matching vector, so
the final frames are always the official artwork.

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
  used for the characters and for brand text accents (COMING SOON, tagline accent, rule).
- `colors.orange` – soft horizon haze. `colors.navy` – background.
  `colors.steel` – road markings and disclosure text. `colors.white` – brand name.
- `tagline`, `taglineAccentFromWord`, `comingSoon` – on-screen copy ("Delivering Trust" is shown in logo orange).
- `disclosure` – optional small line under COMING SOON; it is empty (hidden) now. Put text in it to show it again.
- `fonts` – font names for reference; actual loading is in `src\brand\fonts.ts`
  (swap the `@remotion/google-fonts/<Font>` import to change a font).
- `timing` – when each beat starts (seconds): `charactersEnter`, `charactersStop`,
  `reachStart`, `handsMeet`, `shakeEnd`, `morphStart`, `discStart`, `ringStart`,
  `morphEnd`, `logoLock`, then the text cues. SFX and animations follow these cues.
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
  import {CharacterLogoReveal} from './components/CharacterLogoReveal';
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
| **flubber** | Used for the body shape morph (MIT licence, pure JavaScript, no network or native code). |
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

Story (v2) checks:

- Full 1080×1920 render: 450 frames, 30 fps, H.264 yuv420p + AAC 48 kHz stereo, decodes with no errors.
- Inspected keyframes across every beat (breakdown, phone request, signal, walk, repair, headlights, gratitude, handshake, morph, ring, name, tagline, hold).
- On-screen text checked: "SaarthiMitra" and "Driving Safety, Delivering Trust"
- Final logo is the original logo file, shown without filters or distortion.
- Mix loudness ≈ −17 LUFS integrated, peaks ≈ −3 dBFS.

## Reel 01: full 13-beat Instagram commercial

Compositions `Reel01` (burned-in English subtitles), `Reel01-NoSubtitles`, `Reel01-SafeZones` and the still `Reel01-Cover`.

1. `bash scripts/reel/prepare_clips.sh <folder with shot01.mp4 … shot13.mp4>` grades and upscales the approved clips into `public/reel/` (not committed; originals are never changed).
2. Optional: put narration takes in `public/reel/audio/narration/<ID>.wav` (IDs in `scripts/reel/build_timeline.py`).
3. `python scripts/reel/build_timeline.py` writes `src/reel/timeline.json` (shots, narration, dialogue, subtitles, labels). Edit the tables at the top of that script to change the cut.
4. `python scripts/reel/mix_audio.py` builds the original score, sound design and stems, and mixes to −14 LUFS.
5. `python scripts/reel/export_text.py out/` writes the SRT, Hindi transcript, recording sheet and Editing_Timeline.json.
6. `npx remotion render Reel01 out/SaarthiMitra_Reel_01_Final.mp4 --video-bitrate=16M --audio-bitrate=256k`
7. `bash scripts/reel/qa_check.sh out/SaarthiMitra_Reel_01_Final.mp4`

Fonts are bundled in `public/fonts` so renders do not depend on a font CDN.
