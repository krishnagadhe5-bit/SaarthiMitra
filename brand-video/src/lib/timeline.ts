import {Easing} from 'remotion';
import {brand} from '../brand/brand.config';

export const FPS = brand.video.fps;
export const DURATION_IN_FRAMES = Math.round(brand.video.durationSec * FPS);

/** Seconds -> frame number. */
export const sec = (s: number) => Math.round(s * FPS);

/** Named frame cues derived from brand.timing. */
export const cue = Object.fromEntries(
  Object.entries(brand.timing).map(([k, v]) => [k, sec(v)]),
) as {[K in keyof typeof brand.timing]: number};

/** Professional easing curves used throughout (cubic-bezier, film-style). */
export const ease = {
  /** Smooth, decelerating entrance (expo-out feel). */
  out: Easing.bezier(0.16, 1, 0.3, 1),
  /** Gentle ease in and out for camera-like moves. */
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  /** Accelerating into an impact. */
  in: Easing.bezier(0.55, 0, 1, 0.45),
};

export const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
