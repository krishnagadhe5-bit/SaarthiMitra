import React from 'react';
import {brand} from '../brand/brand.config';
import {type Vec} from '../lib/rig';

const c = brand.colors;

/** Smartphone held in the driver's hand. */
export const Phone: React.FC<{at: Vec; scale: number; glow: number}> = ({at, scale, glow}) => {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${at.x} ${at.y}) scale(${scale}) rotate(-8)`}>
      <rect x={-30} y={-62} width={60} height={110} rx={12} fill="#111827" />
      <rect x={-24} y={-54} width={48} height={90} rx={7} fill={glow > 0 ? '#DCEBFF' : '#1E3A5F'} />
      {/* location pin on screen */}
      <path d="M0,-30 c-11,0 -18,8 -18,17 c0,12 18,28 18,28 c0,0 18,-16 18,-28 c0,-9 -7,-17 -18,-17 z" fill={c.logoBlue} opacity={0.35 + 0.65 * glow} />
      <circle cx={0} cy={-14} r={6} fill="#DCEBFF" />
    </g>
  );
};

/** Location pin icon (used in the request bubble). */
const Pin: React.FC<{x: number; y: number; s: number; color: string}> = ({x, y, s, color}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M0,-40 c-22,0 -36,16 -36,34 c0,24 36,58 36,58 c0,0 36,-34 36,-58 c0,-18 -14,-34 -36,-34 z" fill={color} />
    <circle cx={0} cy={-6} r={13} fill="#FFFFFF" />
  </g>
);

/** Expanding rings around a point (phone "send", request "received"). */
export const Pulse: React.FC<{at: Vec; t: number; color: string}> = ({at, t, color}) => {
  if (t <= 0 || t >= 1) return null;
  return (
    <g>
      {[0, 0.35].map((d) => {
        const p = (t - d) / (1 - d);
        if (p <= 0) return null;
        return <circle key={d} cx={at.x} cy={at.y} r={40 + p * 170} fill="none" stroke={color} strokeWidth={10 * (1 - p) + 2} opacity={0.55 * (1 - p)} />;
      })}
    </g>
  );
};

/** The request travelling along the highway: a dashed trace and a moving pin dot. */
export const Signal: React.FC<{path: Vec[]; t: number; fade: number}> = ({path, t, fade}) => {
  if (t <= 0 || fade <= 0) return null;
  // Arc-length parametrisation of the polyline.
  const seg = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
  const total = seg.reduce((a, b) => a + b, 0);
  let left = total * Math.min(t, 1);
  const pts: Vec[] = [path[0]];
  let head = path[0];
  for (let i = 0; i < seg.length; i++) {
    if (left >= seg[i]) {
      pts.push(path[i + 1]);
      head = path[i + 1];
      left -= seg[i];
    } else {
      const k = left / seg[i];
      head = {x: path[i].x + (path[i + 1].x - path[i].x) * k, y: path[i].y + (path[i + 1].y - path[i].y) * k};
      pts.push(head);
      break;
    }
  }
  return (
    <g opacity={fade}>
      <polyline
        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke={c.logoOrange}
        strokeWidth={10}
        strokeDasharray="26 30"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.75}
      />
      {t < 1 ? (
        <g>
          <circle cx={head.x} cy={head.y} r={30} fill={c.logoOrange} opacity={0.25} />
          <circle cx={head.x} cy={head.y} r={17} fill={c.logoOrange} />
          <circle cx={head.x} cy={head.y} r={7} fill="#FFFFFF" />
        </g>
      ) : null}
    </g>
  );
};

/** Speech-style bubble with a location pin: "help request received". */
export const RequestBubble: React.FC<{at: Vec; scale: number}> = ({at, scale}) => {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${at.x} ${at.y}) scale(${scale})`}>
      <path d="M-120,-200 h240 a30,30 0 0 1 30,30 v120 a30,30 0 0 1 -30,30 h-95 l-25,40 l-25,-40 h-95 a30,30 0 0 1 -30,-30 v-120 a30,30 0 0 1 30,-30 z" fill="#FFFFFF" />
      <Pin x={-55} y={-102} s={1} color={c.logoBlue} />
      {/* small truck glyph */}
      <g transform="translate(20 -125)">
        <rect x={0} y={0} width={62} height={44} rx={6} fill={c.steel} />
        <path d="M62,12 h24 l14,16 v16 h-38 z" fill={c.steel} />
        <circle cx={18} cy={50} r={10} fill="#334155" />
        <circle cx={78} cy={50} r={10} fill="#334155" />
      </g>
    </g>
  );
};

/** Toolbox; (x, y) is the top of the handle. */
export const Toolbox: React.FC<{x: number; y: number; tilt?: number; opacity?: number}> = ({x, y, tilt = 0, opacity = 1}) => {
  if (opacity <= 0) return null;
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`} opacity={opacity}>
      <path d="M-60,40 v-28 a12,12 0 0 1 12,-12 h96 a12,12 0 0 1 12,12 v28" fill="none" stroke="#2A3344" strokeWidth={14} />
      <rect x={-130} y={40} width={260} height={56} rx={10} fill="#C2410C" />
      <rect x={-130} y={90} width={260} height={120} rx={12} fill="#9A3412" />
      <rect x={-22} y={84} width={44} height={22} rx={5} fill="#E2E8F0" />
    </g>
  );
};

/** Spanner in the mechanic's hand. */
export const Wrench: React.FC<{at: Vec; angle: number; opacity: number}> = ({at, angle, opacity}) => {
  if (opacity <= 0) return null;
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${angle})`} opacity={opacity}>
      <rect x={-12} y={-10} width={150} height={24} rx={12} fill="#CBD5E1" />
      <path d="M130,-26 a34,34 0 1 1 0,56 l0,-18 a14,14 0 1 0 0,-20 z" fill="#CBD5E1" />
    </g>
  );
};
