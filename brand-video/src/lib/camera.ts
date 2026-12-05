import {interpolate} from 'remotion';
import {brand} from '../brand/brand.config';
import {FPS, clamp, cue, ease} from './timeline';

/**
 * Shared "virtual camera" so the road, light trails and particles all use the
 * same perspective. Everything is a pure function of the frame number, so the
 * Studio preview and the rendered MP4 are identical.
 */
export const CENTER_X = brand.video.width / 2;
/** Focal length in px. */
export const FOCAL = 900;
/** Camera height above the road (world units). */
export const CAM_HEIGHT = 1;

/** Vanishing point Y: the camera tilts up slightly when the logo moves up. */
export const vanishingY = (frame: number) =>
  interpolate(
    frame,
    [cue.logoMoveUp, cue.logoMoveUp + 24],
    [brand.layout.vanishingY, brand.layout.vanishingY - 110],
    {...clamp, easing: ease.inOut},
  );

/**
 * Distance travelled along the road. Fast at first, then the vehicle eases to a
 * calm cruise after the logo impact (closed form, no per-frame state).
 */
export const roadDistance = (frame: number) => {
  const t = frame / FPS;
  const tc = cue.convergeAt / FPS;
  const vFast = 14;
  const vCruise = 2.5;
  const tau = 0.6;
  if (t <= tc) return vFast * t;
  const dt = t - tc;
  return vFast * tc + (vFast - vCruise) * tau * (1 - Math.exp(-dt / tau)) + vCruise * dt;
};

/** Project a world point (x lateral, h height, z depth) to screen space. */
export const project = (frame: number, x: number, h: number, z: number) => ({
  x: CENTER_X + (FOCAL * x) / z,
  y: vanishingY(frame) + (FOCAL * (CAM_HEIGHT - h)) / z,
});
