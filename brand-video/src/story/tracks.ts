import {Easing, interpolate} from 'remotion';
import {type Vec, lerp} from '../lib/rig';
import {FPS} from '../lib/timeline';
import {story} from './story.config';

/** Story beat (seconds) -> frame. */
export const T = Object.fromEntries(Object.entries(story.t).map(([k, s]) => [k, s * FPS])) as {
  [K in keyof typeof story.t]: number;
};

export const inOut = Easing.bezier(0.65, 0, 0.35, 1);
export const out = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** 0..1 between two frames with an ease. */
export const ramp = (f: number, a: number, b: number, easing = inOut) =>
  interpolate(f, [a, b], [0, 1], {...clamp, easing});

export type Key<V> = [frame: number, value: V];

/** Piecewise keyframe track for numbers (eased between keys, held outside). */
export const track = (keys: Key<number>[], f: number, easing = inOut): number => {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i];
    const [f0, v0] = keys[i - 1];
    if (f <= f1) return v0 + (v1 - v0) * easing((f - f0) / Math.max(f1 - f0, 1e-6));
  }
  return keys[keys.length - 1][1];
};

/** Piecewise keyframe track for points. */
export const trackVec = (keys: Key<Vec>[], f: number, easing = inOut): Vec => {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i];
    const [f0, v0] = keys[i - 1];
    if (f <= f1) return lerp(v0, v1, easing((f - f0) / Math.max(f1 - f0, 1e-6)));
  }
  return keys[keys.length - 1][1];
};

/** Total distance travelled along a number track up to frame f (drives walk cycles). */
export const travelled = (keys: Key<number>[], f: number, easing = inOut): number => {
  let d = 0;
  for (let i = 1; i < keys.length; i++) {
    const [f0, v0] = keys[i - 1];
    const [f1] = keys[i];
    if (f <= f0) break;
    const end = Math.min(f, f1);
    d += Math.abs(track(keys, end, easing) - v0);
  }
  return d;
};
