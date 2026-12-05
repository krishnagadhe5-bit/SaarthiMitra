import React from 'react';
import {AbsoluteFill, interpolate, random, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {project, roadDistance} from '../lib/camera';
import {clamp} from '../lib/timeline';

const {width: W, height: H} = brand.video;

const COUNT = 90;
const DEPTH = 24; // particles live between z = 0.4 and z = 0.4 + DEPTH

const PARTICLES = new Array(COUNT).fill(0).map((_, i) => {
  const r = (k: string) => random(`p-${i}-${k}`);
  return {
    x: (r('x') - 0.5) * 9,
    h: r('h') * 4.2 - 0.6,
    z0: r('z') * DEPTH,
    size: 0.008 + r('s') * 0.016, // world size
    warm: r('w') > 0.5, // half orange, half blue (official logo colours)
    alpha: 0.25 + r('a') * 0.5,
    parallax: 0.35 + r('p') * 0.4, // airborne dust moves slower than the road
  };
});

/**
 * Atmospheric dust / bokeh drifting past the camera. Positions come from
 * Remotion's seeded random(), and motion is tied to the shared road distance,
 * so particles slow down together with the road. Fast particles are stretched
 * along their motion direction as a light motion-blur.
 */
export const CinematicParticles: React.FC<{opacity?: number}> = ({opacity = 1}) => {
  const frame = useCurrentFrame();
  const dist = roadDistance(frame);
  const prevDist = roadDistance(frame - 1);
  const c = brand.colors;

  return (
    <AbsoluteFill style={{opacity}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <radialGradient id="mote">
            <stop offset="0" stopColor="#CFE9FF" stopOpacity={1} />
            <stop offset="0.5" stopColor={c.logoBlue} stopOpacity={0.9} />
            <stop offset="1" stopColor={c.logoBlue} stopOpacity={0} />
          </radialGradient>
          <radialGradient id="moteWarm">
            <stop offset="0" stopColor="#FFE2B8" stopOpacity={1} />
            <stop offset="0.5" stopColor={c.logoOrange} stopOpacity={0.9} />
            <stop offset="1" stopColor={c.logoOrange} stopOpacity={0} />
          </radialGradient>
        </defs>
        {PARTICLES.map((p, i) => {
          const travel = dist * p.parallax;
          const z = 0.4 + (((p.z0 - travel) % DEPTH) + DEPTH) % DEPTH;
          const zPrev = 0.4 + (((p.z0 - prevDist * p.parallax) % DEPTH) + DEPTH) % DEPTH;
          const s = project(frame, p.x, p.h, z);
          const sp = project(frame - 1, p.x, p.h, zPrev);
          const r = Math.min((900 * p.size) / z, 22);
          // Fade in from the distance and out right before passing the lens (no popping).
          const a =
            p.alpha *
            interpolate(z, [0.4, 1.2, DEPTH * 0.6, DEPTH], [0, 1, 1, 0], clamp);
          if (a <= 0.01 || s.x < -50 || s.x > W + 50 || s.y < -50 || s.y > H + 50) return null;
          const wrapped = Math.abs(z - zPrev) > DEPTH / 2;
          const vx = wrapped ? 0 : s.x - sp.x;
          const vy = wrapped ? 0 : s.y - sp.y;
          const speed = Math.hypot(vx, vy);
          const stretch = 1 + Math.min(speed / Math.max(r, 1), 6) * 0.5;
          const angle = (Math.atan2(vy, vx) * 180) / Math.PI;
          return (
            <ellipse
              key={i}
              cx={s.x}
              cy={s.y}
              rx={r * stretch}
              ry={r}
              transform={`rotate(${angle} ${s.x} ${s.y})`}
              fill={p.warm ? 'url(#moteWarm)' : 'url(#mote)'}
              opacity={a}
            />
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
