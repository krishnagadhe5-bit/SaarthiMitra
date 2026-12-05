import React from 'react';
import {AbsoluteFill, Easing, interpolate, random, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {FOCAL, project} from '../lib/camera';
import {clamp, cue} from '../lib/timeline';

const {width: W, height: H} = brand.video;

type Trail = {
  id: string;
  x: number; // lateral world position
  h: number; // height above road
  start: number; // frame the trail enters
  arrive: number; // frame it reaches the vanishing point
  length: number; // world length of the streak
  thickness: number; // world thickness
  opacity: number;
  hot: boolean; // brighter, whiter core
};

const NEAR_Z = 0.32;
/** Inverse depth at which a trail sits just outside the frame edge, so it enters immediately. */
const entryInvZ = (t: Trail) =>
  Math.min(600 / (FOCAL * Math.abs(t.x)), 1050 / (FOCAL * Math.max(Math.abs(1 - t.h), 0.05)));
/** Gentle acceleration into the vanishing point. */
const travelEase = Easing.bezier(0.42, 0, 0.82, 0.62);
const FAR_Z = 420;

/**
 * Two waves of trails:
 *  - "flow" trails stream in during 0-2 s and reach the centre at staggered times;
 *  - "converge" trails all arrive together at the logo impact.
 */
const makeTrails = (count: number, wave: 'flow' | 'converge'): Trail[] =>
  new Array(count).fill(0).map((_, i) => {
    const r = (k: string) => random(`${wave}-${i}-${k}`);
    const side = i % 2 === 0 ? -1 : 1;
    const overhead = r('h') > 0.62;
    const start = wave === 'flow' ? Math.round(i * 4.5 + r('s') * 4) - 14 : 18 + Math.round(r('s') * 22);
    const arrive =
      wave === 'flow'
        ? Math.min(start + 26 + Math.round(r('d') * 14), cue.convergeAt - 8)
        : cue.convergeAt - Math.round(r('a') * 4);
    return {
      id: `${wave}${i}`,
      x: side * (0.45 + r('x') * 1.9),
      h: overhead ? 1.7 + r('hh') * 1.1 : 0.12 + r('hh') * 0.45,
      start,
      arrive,
      length: 2.2 + r('l') * 3.2,
      thickness: 0.03 + r('t') * 0.035,
      opacity: (overhead ? 0.55 + r('o') * 0.25 : 0.75 + r('o') * 0.25) * (wave === 'flow' ? 0.85 : 1),
      hot: r('hot') > 0.7,
    };
  });

/** A few calm ambient trails after the impact, so the scene never freezes. */
const makeAmbient = (count: number): Trail[] =>
  new Array(count).fill(0).map((_, i) => {
    const r = (k: string) => random(`ambient-${i}-${k}`);
    const side = i % 2 === 0 ? 1 : -1;
    const start = cue.convergeAt + 24 + Math.round(i * 22 + r('s') * 10);
    return {
      id: `a${i}`,
      x: side * (1.1 + r('x') * 1.8),
      h: r('h') > 0.5 ? 0.2 + r('hh') * 0.3 : 1.9 + r('hh') * 0.8,
      start,
      arrive: start + 70 + Math.round(r('d') * 30),
      length: 2 + r('l') * 2,
      thickness: 0.03 + r('t') * 0.02,
      opacity: 0.28 + r('o') * 0.12,
      hot: false,
    };
  });

const TRAILS: Trail[] = [...makeTrails(9, 'flow'), ...makeTrails(14, 'converge'), ...makeAmbient(4)];

const trailGeometry = (frame: number, t: Trail) => {
  if (frame < t.start || frame > t.arrive + 2) return null;
  // Screen-space travel is proportional to 1/z, so interpolate inverse depth:
  // the streak accelerates smoothly into the centre (no linear sliding).
  const invHead = interpolate(frame, [t.start, t.arrive], [entryInvZ(t), 1 / FAR_Z], {
    ...clamp,
    easing: travelEase,
  });
  const zHead = 1 / invHead;
  const zTail = Math.max(zHead - t.length, NEAR_Z * 0.8);
  const head = project(frame, t.x, t.h, zHead);
  const tail = project(frame, t.x, t.h, zTail);
  const dx = head.x - tail.x;
  const dy = head.y - tail.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const wH = Math.min((FOCAL * t.thickness) / zHead, 18);
  const wT = Math.min((FOCAL * t.thickness) / zTail, 24);
  const fadeIn = interpolate(frame, [t.start, t.start + 8], [0, 1], clamp);
  const fadeOut = interpolate(frame, [t.arrive - 3, t.arrive + 2], [1, 0], clamp);
  return {
    head,
    tail,
    wH,
    points: [
      [tail.x + (nx * wT) / 2, tail.y + (ny * wT) / 2],
      [head.x + (nx * wH) / 2, head.y + (ny * wH) / 2],
      [head.x - (nx * wH) / 2, head.y - (ny * wH) / 2],
      [tail.x - (nx * wT) / 2, tail.y - (ny * wT) / 2],
    ]
      .map((p) => p.join(','))
      .join(' '),
    alpha: t.opacity * fadeIn * fadeOut,
  };
};

/**
 * Orange light trails (like long-exposure tail lights) that travel along the
 * road's perspective lines and converge on the vanishing point.
 * A blurred copy gives a controlled glow; the sharp copy keeps edges crisp.
 */
export const LightTrails: React.FC<{opacity?: number}> = ({opacity = 1}) => {
  const frame = useCurrentFrame();
  const c = brand.colors;
  const shapes = TRAILS.map((t) => ({t, g: trailGeometry(frame, t)})).filter(
    (s): s is {t: Trail; g: NonNullable<ReturnType<typeof trailGeometry>>} => s.g !== null,
  );

  const layer = (glow: boolean) =>
    shapes.map(({t, g}) => (
      <g key={`${t.id}-${glow}`} opacity={g.alpha}>
        <defs>
          <linearGradient
            id={`grad-${t.id}-${glow}`}
            gradientUnits="userSpaceOnUse"
            x1={g.tail.x}
            y1={g.tail.y}
            x2={g.head.x}
            y2={g.head.y}
          >
            <stop offset="0" stopColor={c.orange} stopOpacity={0} />
            <stop offset="0.55" stopColor={c.orange} stopOpacity={0.75} />
            <stop offset="1" stopColor={t.hot ? '#FFE3C2' : '#FFB070'} stopOpacity={1} />
          </linearGradient>
        </defs>
        <polygon points={g.points} fill={`url(#grad-${t.id}-${glow})`} />
        <circle cx={g.head.x} cy={g.head.y} r={g.wH * 0.55} fill={t.hot ? '#FFF1E0' : '#FFC48A'} />
      </g>
    ));

  return (
    <AbsoluteFill style={{mixBlendMode: 'screen', opacity}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <filter id="trailGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
        <g filter="url(#trailGlow)" opacity={0.6}>
          {layer(true)}
        </g>
        <g>{layer(false)}</g>
      </svg>
    </AbsoluteFill>
  );
};
