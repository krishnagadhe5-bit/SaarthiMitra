import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {brand} from '../brand/brand.config';
import {clamp, cue, ease} from '../lib/timeline';

/** Logo centre Y over time: appears at the vanishing point, then glides up. */
export const logoCenterY = (frame: number) =>
  interpolate(
    frame,
    [cue.logoMoveUp, cue.logoMoveUp + 24],
    [brand.layout.vanishingY, brand.layout.logoFinalY],
    {...clamp, easing: ease.inOut},
  );

/**
 * Reveals the official logo where the light trails converge:
 * a short controlled flash, one thin shock-ring, and a spring scale-in.
 * The logo image itself is never recoloured or distorted (uniform scale only),
 * and once settled it has no filter on it, so it stays perfectly sharp.
 */
export const LogoReveal: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = brand.colors;
  const size = brand.logo.size;
  const t0 = cue.convergeAt - 2;

  const pop = spring({frame: frame - t0, fps, config: {damping: 14, stiffness: 120, mass: 0.9}});
  const scale = interpolate(pop, [0, 1], [0.62, 1]);
  const opacity = interpolate(frame, [t0, t0 + 9], [0, 1], clamp);
  const blur = interpolate(frame, [t0, t0 + 14], [14, 0], clamp);

  // Impact flash: quick in, slower out. Peak kept below full white.
  const flash = interpolate(frame, [t0 - 2, t0 + 2, t0 + 22], [0, 0.7, 0], clamp);
  // Single expanding ring.
  const ringP = interpolate(frame, [t0 + 1, t0 + 30], [0, 1], {...clamp, easing: ease.out});
  const ringR = interpolate(ringP, [0, 1], [size * 0.5, size * 1.35]);
  const ringA = interpolate(ringP, [0, 0.15, 1], [0, 0.55, 0]);
  // Soft halo behind the logo that settles to a restrained level.
  const halo = interpolate(frame, [t0, t0 + 10, t0 + 50], [0, 0.85, 0.38], clamp);

  const cy = logoCenterY(frame);
  const cx = brand.video.width / 2;

  return (
    <AbsoluteFill>
      {/* Halo */}
      <div
        style={{
          position: 'absolute',
          left: cx - size,
          top: cy - size,
          width: size * 2,
          height: size * 2,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${c.orange}88 0%, ${c.orange}22 38%, transparent 66%)`,
          opacity: halo,
        }}
      />
      {/* Impact flash */}
      <div
        style={{
          position: 'absolute',
          left: cx - size * 1.4,
          top: cy - size * 1.4,
          width: size * 2.8,
          height: size * 2.8,
          borderRadius: '50%',
          background: 'radial-gradient(circle, #FFF4E6 0%, #FFB36680 22%, transparent 60%)',
          opacity: flash,
        }}
      />
      {/* Shock ring */}
      <div
        style={{
          position: 'absolute',
          left: cx - ringR,
          top: cy - ringR,
          width: ringR * 2,
          height: ringR * 2,
          borderRadius: '50%',
          border: `3px solid ${c.orange}`,
          boxShadow: `0 0 18px ${c.orange}`,
          opacity: ringA,
        }}
      />
      {/* Official logo */}
      <Img
        src={staticFile(brand.logo.src)}
        style={{
          position: 'absolute',
          left: cx - size / 2,
          top: cy - size / 2,
          width: size,
          height: size,
          opacity,
          transform: `scale(${scale})`,
          filter: blur > 0.01 ? `blur(${blur}px)` : undefined,
          boxShadow: '0 20px 60px rgba(0,0,0,0.45)',
          borderRadius: '50%',
        }}
      />
    </AbsoluteFill>
  );
};
