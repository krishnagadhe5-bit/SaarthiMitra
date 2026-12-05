import React from 'react';

/**
 * Minimalist side-view commercial truck (faces right), drawn in world units.
 * `x` is the front bumper position, `groundY` the road surface.
 */
export type TruckState = {
  x: number;
  groundY: number;
  wheelAngle: number; // radians
  bodyDy: number; // suspension / engine shake
  door: number; // 0 closed .. 1 open
  hazard: boolean;
  headlights: number; // 0..1
  opacity: number;
};

const C = {
  box: '#8A97AB',
  boxShade: '#738197',
  cab: '#A3AFC0',
  cabShade: '#8794A8',
  trim: '#334155',
  chassis: '#1E2733',
  glass: '#0E1626',
  glassHi: '#22324D',
  tyre: '#0B0F17',
  rim: '#64748B',
  amber: '#FFB020',
};

const Wheel: React.FC<{cx: number; cy: number; a: number}> = ({cx, cy, a}) => (
  <g>
    <circle cx={cx} cy={cy} r={112} fill={C.tyre} />
    <circle cx={cx} cy={cy} r={58} fill={C.rim} />
    {new Array(5).fill(0).map((_, i) => {
      const t = a + (i / 5) * Math.PI * 2;
      return <circle key={i} cx={cx + Math.cos(t) * 34} cy={cy + Math.sin(t) * 34} r={9} fill={C.trim} />;
    })}
    <circle cx={cx} cy={cy} r={16} fill={C.trim} />
  </g>
);

export const Truck: React.FC<{s: TruckState}> = ({s}) => {
  if (s.opacity <= 0) return null;
  const F = s.x;
  const g = s.groundY;
  const wy = g - 112;
  const d = s.bodyDy;
  const doorX0 = F - 560;
  const doorX1 = F - 300;
  const doorW = (doorX1 - doorX0) * (1 - 0.78 * s.door);
  return (
    <g opacity={s.opacity}>
      {/* headlight beam (only once repaired) */}
      {s.headlights > 0 ? (
        <polygon
          points={`${F},${g - 330 + d} ${F + 900},${g - 470 + d} ${F + 900},${g - 120 + d} ${F},${g - 280 + d}`}
          fill="url(#beam)"
          opacity={s.headlights}
        />
      ) : null}
      <g transform={`translate(0 ${d})`}>
        {/* cargo box */}
        <rect x={F - 1900} y={g - 1250} width={1320} height={1000} rx={26} fill={C.box} />
        <rect x={F - 1900} y={g - 1250} width={1320} height={70} rx={26} fill={C.boxShade} />
        {[0.25, 0.5, 0.75].map((k) => (
          <rect key={k} x={F - 1900 + 1320 * k - 4} y={g - 1180} width={8} height={930} fill={C.boxShade} opacity={0.7} />
        ))}
        {/* rear hazard */}
        <rect x={F - 1912} y={g - 330} width={22} height={60} rx={6} fill={s.hazard ? C.amber : '#5B4520'} />
        {/* chassis */}
        <rect x={F - 1900} y={g - 260} width={1880} height={70} rx={10} fill={C.chassis} />
        {/* cab */}
        <path
          d={`M${F - 560},${g - 1140} L${F - 190},${g - 1140} Q${F - 150},${g - 1140} ${F - 135},${g - 1100}
              L${F - 20},${g - 800} Q${F},${g - 760} ${F},${g - 720} L${F},${g - 200} L${F - 560},${g - 200} Z`}
          fill={C.cab}
        />
        {/* windshield edge + side window */}
        <path d={`M${F - 165},${g - 1095} L${F - 50},${g - 790} L${F - 28},${g - 790} L${F - 140},${g - 1095} Z`} fill={C.glass} />
        {/* door opening (dark cab interior shows when the door swings open) */}
        <rect x={doorX0} y={g - 1080} width={doorX1 - doorX0} height={860} rx={14} fill="#05080F" />
        <g>
          <rect x={doorX0} y={g - 1080} width={doorW} height={860} rx={14} fill={C.cabShade} />
          <rect x={doorX0 + 22 * (doorW / (doorX1 - doorX0))} y={g - 1050} width={Math.max(0, doorW - 44)} height={300} rx={12} fill={C.glass} />
          <rect
            x={doorX0 + doorW - 70 * (doorW / (doorX1 - doorX0))}
            y={g - 640}
            width={44 * (doorW / (doorX1 - doorX0))}
            height={14}
            rx={7}
            fill={C.trim}
          />
        </g>
        {/* front window */}
        <path d={`M${F - 290},${g - 1080} L${F - 175},${g - 1080} L${F - 70},${g - 790} L${F - 290},${g - 790} Z`} fill={C.glass} />
        <path d={`M${F - 270},${g - 1060} L${F - 200},${g - 1060} L${F - 230},${g - 960} L${F - 270},${g - 960} Z`} fill={C.glassHi} opacity={0.6} />
        {/* grille, headlight, bumper */}
        <rect x={F - 34} y={g - 700} width={34} height={300} rx={8} fill={C.trim} />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={F - 30} y={g - 680 + i * 56} width={26} height={10} rx={4} fill="#1B2433" />
        ))}
        <rect
          x={F - 44}
          y={g - 360}
          width={44}
          height={70}
          rx={12}
          fill={s.headlights > 0 ? `rgba(255,236,200,${0.45 + 0.55 * s.headlights})` : '#3B475A'}
        />
        <rect x={F - 30} y={g - 790} width={30} height={60} rx={8} fill={s.hazard ? C.amber : '#5B4520'} />
        <rect x={F - 70} y={g - 250} width={96} height={64} rx={14} fill={C.trim} />
        {/* step */}
        <rect x={F - 540} y={g - 230} width={200} height={26} rx={8} fill={C.trim} />
      </g>
      <Wheel cx={F - 1640} cy={wy} a={s.wheelAngle} />
      <Wheel cx={F - 1385} cy={wy} a={s.wheelAngle} />
      <Wheel cx={F - 330} cy={wy} a={s.wheelAngle} />
    </g>
  );
};
