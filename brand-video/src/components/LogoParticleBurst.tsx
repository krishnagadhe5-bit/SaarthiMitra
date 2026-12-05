import React from 'react';
import {AbsoluteFill, Easing, interpolate, random, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {logoCenterY} from './LogoReveal';
import {clamp, cue} from '../lib/timeline';

const {width: W, height: H} = brand.video;

type Spark = {
  angle: number;
  speed: number; // final travel distance in px
  size: number;
  delay: number;
  life: number; // frames
  blue: boolean;
  drift: number;
  alpha: number;
};

const COUNT = 170;
const SPARKS: Spark[] = new Array(COUNT).fill(0).map((_, i) => {
  const r = (k: string) => random(`burst-${i}-${k}`);
  return {
    angle: r('a') * Math.PI * 2,
    speed: 220 + Math.pow(r('s'), 0.7) * 620,
    size: 2.2 + r('z') * 5,
    delay: Math.round(r('d') * 6),
    life: 45 + Math.round(r('l') * 50),
    blue: i % 2 === 0,
    drift: (r('dr') - 0.5) * 40,
    alpha: 0.55 + r('al') * 0.45,
  };
});

const decel = Easing.bezier(0.1, 0.9, 0.3, 1);

/**
 * Burst of blue and orange particles (the two official logo colours) thrown
 * out from the logo at the moment of impact. They decelerate, drift and fade,
 * so the logo itself stays clean and readable.
 */
export const LogoParticleBurst: React.FC<{start?: number}> = ({start = cue.convergeAt - 1}) => {
  const frame = useCurrentFrame();
  if (frame < start) return null;
  const cx = W / 2;
  const cy = logoCenterY(start); // burst originates where the logo appears
  const rim = brand.logo.size * 0.42;
  const c = brand.colors;

  return (
    <AbsoluteFill style={{mixBlendMode: 'screen'}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <radialGradient id="sparkBlue">
            <stop offset="0" stopColor="#BFE4FF" />
            <stop offset="0.45" stopColor={c.logoBlue} />
            <stop offset="1" stopColor={c.logoBlue} stopOpacity={0} />
          </radialGradient>
          <radialGradient id="sparkOrange">
            <stop offset="0" stopColor="#FFE7C2" />
            <stop offset="0.45" stopColor={c.logoOrange} />
            <stop offset="1" stopColor={c.logoOrange} stopOpacity={0} />
          </radialGradient>
        </defs>
        {SPARKS.map((s, i) => {
          const t = frame - start - s.delay;
          if (t < 0 || t > s.life) return null;
          const p = interpolate(t, [0, s.life], [0, 1], {...clamp, easing: decel});
          const d = rim + s.speed * p;
          const x = cx + Math.cos(s.angle) * d;
          // A little gravity-free float upward as they slow down.
          const y = cy + Math.sin(s.angle) * d - (t / s.life) * 30 + s.drift * p;
          const a = s.alpha * interpolate(t, [0, 3, s.life * 0.55, s.life], [0, 1, 0.8, 0], clamp);
          // Fast early motion is stretched along the direction of travel (motion blur).
          const vel = interpolate(t, [0, 10, 20], [5, 2, 1], clamp);
          const r = s.size;
          const deg = (s.angle * 180) / Math.PI;
          return (
            <ellipse
              key={i}
              cx={x}
              cy={y}
              rx={r * vel}
              ry={r}
              transform={`rotate(${deg} ${x} ${y})`}
              fill={s.blue ? 'url(#sparkBlue)' : 'url(#sparkOrange)'}
              opacity={a}
            />
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
