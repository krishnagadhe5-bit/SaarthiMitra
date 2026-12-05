/**
 * SaarthiMitra brand configuration.
 *
 * This is the ONE file to edit when you reuse the brand reveal in another
 * advertisement: logo, colours, copy, fonts, audio files and timing all live here.
 * Every component reads from this object, nothing is hard-coded elsewhere.
 */

export const brand = {
  name: 'SaarthiMitra',
  /** Tagline shown on the end card. */
  tagline: 'Driving Safety, Delivering Trust',
  /** Index of the first word shown in logo orange (here: "Delivering Trust"). */
  taglineAccentFromWord: 2,
  comingSoon: 'COMING SOON',
  /** Optional small disclosure line under COMING SOON. Leave empty ('') to hide it. */
  disclosure: '',

  /** Hindi narration line (kept here for reference / subtitles; audio file below). */
  /** Campaign line (not shown on screen in Shot 11). */
  campaignLine: 'Where tyre dies, help will rise.',

  narrationText: 'सारथी मित्र... हर सफर में साथ निभाने का एक नया संकल्प।',

  logo: {
    /**
     * Official icon-only logo, cropped to its circle with a transparent outside.
     * Path is relative to the /public folder.
     */
    src: 'brand/saarthimitra-icon.png',
    /** Rendered logo diameter in px on the 1080x1920 canvas. */
    size: 440,
    /**
     * Pieces for the "handshake" reveal (made by scripts/prepare_logo_split.py):
     * each half of the round badge carries one person; they slide in from the
     * left and right and join hands in the centre.
     */
    split: {
      leftBase: 'brand/split/left-base.png',
      rightBase: 'brand/split/right-base.png',
      leftFigure: 'brand/split/left-figure.png',
      rightFigure: 'brand/split/right-figure.png',
    },
  },

  colors: {
    /** Colours sampled from the official logo. These win over the proposed palette. */
    logoBlue: '#0076C3',
    logoOrange: '#FF9900',
    /** Proposed palette (used for background, light and secondary text). */
    orange: '#FF6B00',
    navy: '#0B1220',
    white: '#FFFFFF',
    steel: '#94A3B8',
  },

  fonts: {
    /** Google Fonts (SIL Open Font License), loaded by src/brand/fonts.ts. */
    display: 'Poppins',
    body: 'Inter',
  },

  audio: {
    /** All paths are relative to /public. */
    music: 'audio/music/emotional-finish.wav',
    whooshIn: 'audio/sfx/whoosh-in.wav',
    whooshConverge: 'audio/sfx/whoosh-converge.wav',
    impact: 'audio/sfx/bass-impact.wav',
    shimmer: 'audio/sfx/light-sweep-shimmer.wav',
    whooshSoft: 'audio/sfx/whoosh-soft.wav',
    narration: {
      /** Replace this file with your recorded Hindi voice-over (same name, WAV or change the path). */
      src: 'audio/narration/narration_hi.wav',
      /** Set to false once a real recording is in place, so the music ducks under the voice. */
      isPlaceholder: true,
      /** When the voice starts, in seconds. */
      startSec: 2.6,
      volume: 1,
    },
    volumes: {
      music: 0.55,
      /** Music volume while narration plays (only when isPlaceholder is false). */
      musicUnderNarration: 0.28,
      sfx: 0.8,
    },
  },

  video: {
    width: 1080,
    height: 1920,
    fps: 30,
    durationSec: 8,
    outputFileName: 'SaarthiMitra_Shot_11_Brand_Reveal.mp4',
  },

  /**
   * Storyboard timing in seconds. Change these to stretch or compress the reveal;
   * all animation and SFX cues follow automatically.
   */
  timing: {
    trailsStart: 0.1,
    halvesEnter: 1.1, // logo halves start sliding in from the sides
    convergeAt: 2.2, // light trails meet, logo halves join hands (impact)
    logoSettle: 3.4,
    logoMoveUp: 3.2, // logo glides up to make room for the name
    nameStart: 4.0,
    sweepStart: 5.1,
    taglineStart: 6.0,
    comingSoonStart: 6.55,
    disclosureStart: 6.8,
  },

  layout: {
    /** Vertical centre of the logo when it is revealed (the road's vanishing point). */
    vanishingY: 900,
    /** Final logo centre Y after the move-up. */
    logoFinalY: 660,
    nameY: 1000,
    taglineY: 1122,
    comingSoonY: 1262,
    disclosureY: 1352,
    /** Instagram / Reels safe area (px from each edge) used by the safe-zone overlay. */
    safe: { top: 250, bottom: 420, side: 60 },
  },
} as const;

export type Brand = typeof brand;
