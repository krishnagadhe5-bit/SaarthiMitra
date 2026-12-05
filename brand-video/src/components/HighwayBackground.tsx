import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {CENTER_X, project, roadDistance, vanishingY} from '../lib/camera';
import {clamp, cue} from '../lib/timeline';

const {width: W, height: H} = brand.video;
const c = brand.colors;

/** Lane dividers (dashed) and road edges (solid), in world units. */
const DASHED_LANES = [-0.95, 0, 0.95];
const EDGES = [-1.9, 1.9];
const DASH_SPACING = 3.2;
const DASH_LENGTH = 1.3;
const NEAR = 0.6;
const FAR = 70;

type Props = {
  /** 0..1, darkens the scene behind the end card for legibility. */
  dim?: number;
};

/**
 * Dark cinematic highway: night sky gradient, horizon haze, perspective road with
 * moving lane markings, and a vignette. Pure SVG, fully deterministic.
 */
export const HighwayBackground: React.FC<Props> = ({dim = 0}) => {
  const frame = useCurrentFrame();
  const vpY = vanishingY(frame);
  const dist = roadDistance(frame);

  // Horizon glow breathes up at the logo impact, then settles.
  const glow = interpolate(
    frame,
    [0, cue.convergeAt - 6, cue.convergeAt + 4, cue.convergeAt + 40],
    [0.16, 0.24, 0.42, 0.22],
    clamp,
  );

  const dashes: React.ReactNode[] = [];
  const offset = dist % DASH_SPACING;
  for (const lane of DASHED_LANES) {
    for (let z0 = NEAR - offset; z0 < FAR; z0 += DASH_SPACING) {
      const zA = Math.max(z0, NEAR * 0.5);
      const zB = z0 + DASH_LENGTH;
      if (zB <= NEAR * 0.5) continue;
      const half = lane === 0 ? 0.035 : 0.028;
      const p1 = project(frame, lane - half, 0, zA);
      const p2 = project(frame, lane + half, 0, zA);
      const p3 = project(frame, lane + half, 0, zB);
      const p4 = project(frame, lane - half, 0, zB);
      // Atmospheric fog: markings fade with distance.
      const fog = interpolate(zA, [NEAR, 8, FAR], [0.55, 0.35, 0], clamp);
      dashes.push(
        <polygon
          key={`${lane}-${z0.toFixed(3)}`}
          points={`${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y} ${p4.x},${p4.y}`}
          fill={c.steel}
          opacity={fog}
        />,
      );
    }
  }

  const edgeNear = (x: number) => project(frame, x, 0, NEAR * 0.5);

  return (
    <AbsoluteFill style={{backgroundColor: c.navy}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <radialGradient id="sky" cx={CENTER_X} cy={vpY} r={H * 0.75} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#17223A" />
            <stop offset="0.45" stopColor={c.navy} />
            <stop offset="1" stopColor="#04070D" />
          </radialGradient>
          <radialGradient id="haze" cx={CENTER_X} cy={vpY} r={620} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={c.orange} stopOpacity={0.9} />
            <stop offset="0.35" stopColor={c.orange} stopOpacity={0.25} />
            <stop offset="1" stopColor={c.orange} stopOpacity={0} />
          </radialGradient>
          <linearGradient id="road" x1="0" y1={vpY} x2="0" y2={H} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#1A2436" stopOpacity={0} />
            <stop offset="0.25" stopColor="#141C2C" stopOpacity={0.8} />
            <stop offset="1" stopColor="#0A0F1A" stopOpacity={1} />
          </linearGradient>
          <linearGradient id="edge" x1="0" y1={vpY} x2="0" y2={H} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={c.steel} stopOpacity={0} />
            <stop offset="1" stopColor={c.steel} stopOpacity={0.45} />
          </linearGradient>
          <radialGradient id="vignette" cx={W / 2} cy={H / 2} r={H * 0.62} gradientUnits="userSpaceOnUse">
            <stop offset="0.45" stopColor="#000" stopOpacity={0} />
            <stop offset="1" stopColor="#000" stopOpacity={0.75} />
          </radialGradient>
        </defs>

        <rect width={W} height={H} fill="url(#sky)" />
        {/* Horizon haze, very soft, so the light trails have somewhere to go. */}
        <ellipse cx={CENTER_X} cy={vpY} rx={760} ry={300} fill="url(#haze)" opacity={glow} />
        {/* Faint horizon line */}
        <rect x={0} y={vpY - 1} width={W} height={2} fill={c.steel} opacity={0.08} />

        {/* Road surface */}
        <polygon
          points={`${CENTER_X},${vpY} ${edgeNear(EDGES[1] + 0.5).x},${edgeNear(EDGES[1] + 0.5).y} ${edgeNear(EDGES[0] - 0.5).x},${edgeNear(EDGES[0] - 0.5).y}`}
          fill="url(#road)"
        />
        {EDGES.map((x) => {
          const n = edgeNear(x);
          return (
            <line key={x} x1={CENTER_X} y1={vpY} x2={n.x} y2={n.y} stroke="url(#edge)" strokeWidth={4} />
          );
        })}
        {dashes}

        <rect width={W} height={H} fill="url(#vignette)" />
        <rect width={W} height={H} fill="#03060C" opacity={dim * 0.55} />
      </svg>
    </AbsoluteFill>
  );
};
