import {brand} from '../brand/brand.config';
import {FPS, cue} from './timeline';

/**
 * Shared "virtual camera" so everything on the road uses the
 * same perspective. Everything is a pure function of the frame number, so the
 * Studio preview and the rendered MP4 are identical.
 */
export const CENTER_X = brand.video.width / 2;
/** Focal length in px. */
export const FOCAL = 900;
/** Camera height above the road (world units). */
export const CAM_HEIGHT = 1;

/** Vanishing point Y (fixed horizon). */
export const vanishingY = (_frame: number) => brand.layout.vanishingY;

/**
 * Distance travelled along the road. Fast at first, then the vehicle eases to a
 * calm cruise after the logo impact (closed form, no per-frame state).
 */
export const roadDistance = (frame: number) => {
  const t = frame / FPS;
  // The camera glides forward, then eases to a calm cruise as the characters meet.
  const tc = cue.handsMeet / FPS - 1;
  const vFast = 6;
  const vCruise = 1.5;
  const tau = 0.8;
  if (t <= tc) return vFast * t;
  const dt = t - tc;
  return vFast * tc + (vFast - vCruise) * tau * (1 - Math.exp(-dt / tau)) + vCruise * dt;
};

/** Project a world point (x lateral, h height, z depth) to screen space. */
export const project = (frame: number, x: number, h: number, z: number) => ({
  x: CENTER_X + (FOCAL * x) / z,
  y: vanishingY(frame) + (FOCAL * (CAM_HEIGHT - h)) / z,
});
