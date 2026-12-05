import {interpolate as flubber} from 'flubber';
import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import geo from '../brand/logo-geometry.json';
import {type Vec, add, circlePoly, deg, lerp, limb, roundedRect, solveIK, v} from '../lib/rig';
import {clamp, cue, ease} from '../lib/timeline';

/*
 * Character-to-logo reveal.
 *
 * The two people of the SaarthiMitra logo come alive as rigged characters
 * (head, torso, two-bone arms and legs). They walk in from the screen edges,
 * stop in the centre, reach out and shake hands. Then, still holding hands,
 * their bodies morph into the exact traced logo silhouettes while the white
 * background grows out of the handshake and the blue border draws itself
 * around them. The traced vector logo then hands over to the original logo
 * file, which it matches, so the last frames are the official artwork.
 *
 * All coordinates below are in the logo's own 1024 x 1024 pixel space.
 */

const S = geo.size; // 1024
const LOGO_PX = brand.logo.size;
const K = LOGO_PX / S; // logo units -> screen px

export type CharacterDef = {
  id: 'blue' | 'orange';
  /** +1 faces/walks right, -1 faces/walks left. */
  dir: 1 | -1;
  color: string;
  head: {cx: number; cy: number; r: number};
  torso: [number, number, number, number]; // x0, y0, x1, y1 of the walking torso
  frontShoulder: Vec;
  backShoulder: Vec;
  hip: Vec;
  /** Where the hand sits in the logo (handshake point). */
  handTarget: Vec;
  /** Horizontal start offset (off-screen). */
  enterOffset: number;
};

export const BLUE: CharacterDef = {
  id: 'blue',
  dir: 1,
  color: brand.colors.logoBlue,
  head: geo.blue.head,
  torso: [150, 394, 330, 735],
  frontShoulder: v(300, 448),
  backShoulder: v(226, 448),
  hip: v(245, 722),
  handTarget: v(533, 672),
  enterOffset: -1250,
};

export const ORANGE: CharacterDef = {
  id: 'orange',
  dir: -1,
  color: brand.colors.logoOrange,
  head: geo.orange.head,
  torso: [694, 394, 874, 735],
  frontShoulder: v(724, 448),
  backShoulder: v(798, 448),
  hip: v(779, 722),
  handTarget: v(466, 634),
  enterOffset: 1250,
};

export const RIG = {
  thigh: 170,
  shin: 160,
  legWidth: 66,
  footLength: 44,
  armWidth: 76,
  handRadius: 42,
  /** Distance covered by one full walk cycle (two steps). */
  cycleLength: 520,
};

// ---- shape morph interpolators (built once) ----
const torsoPoly = (c: CharacterDef) => roundedRect(c.torso[0], c.torso[1], c.torso[2], c.torso[3], 78, 46, 12);
export const MORPH = {
  blueBody: flubber(torsoPoly(BLUE), geo.blue.body, {maxSegmentLength: 4, string: true}),
  orangeBody: flubber(torsoPoly(ORANGE), geo.orange.body, {maxSegmentLength: 4, string: true}),
  blueHand: flubber(circlePoly(BLUE.handTarget.x, BLUE.handTarget.y, RIG.handRadius), geo.blue.hand!, {
    maxSegmentLength: 3,
    string: true,
  }),
};

export const darker = (hex: string, amount: number) => {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number, t: number) => Math.round(c * (1 - amount) + t * amount);
  const r = mix((n >> 16) & 255, 11);
  const g = mix((n >> 8) & 255, 18);
  const b = mix(n & 255, 32);
  return `rgb(${r},${g},${b})`;
};

// ---- timeline helpers ----
const walkEase = Easing.bezier(0.38, 0.38, 0.42, 1); // constant pace, then a natural slow-down
const walkProgress = (f: number) =>
  interpolate(f, [cue.charactersEnter, cue.charactersStop], [0, 1], {...clamp, easing: walkEase});

const smooth = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], {...clamp, easing: ease.inOut});

/** Shared handshake "pump": two gentle up-down shakes that settle exactly on the logo pose. */
const pump = (f: number) => {
  if (f < cue.handsMeet || f > cue.shakeEnd) return 0;
  const t = (f - cue.handsMeet) / (cue.shakeEnd - cue.handsMeet);
  return Math.sin(t * Math.PI * 4) * 13 * (1 - t);
};

type Pose = ReturnType<typeof computePose>;

const computePose = (c: CharacterDef, f: number) => {
  const p = walkProgress(f);
  const offset = c.enterOffset * (1 - p);
  const prevOffset = c.enterOffset * (1 - walkProgress(f - 1));
  const speed = Math.abs(offset - prevOffset);
  const amp = f < cue.charactersEnter ? 0 : Math.min(1, speed / 17);
  const phase = ((Math.abs(c.enterOffset) * p) / RIG.cycleLength) * Math.PI * 2;

  // Upper body bob (twice per cycle) and a slight forward lean while walking.
  const bob = -amp * 9 * Math.abs(Math.sin(phase));
  const lean = c.dir * amp * 10;
  const upper = (pt: Vec) => v(pt.x + offset + lean, pt.y + bob);
  const lower = (pt: Vec) => v(pt.x + offset, pt.y + bob * 0.6);

  // Morph controls.
  const legScale = 1 - smooth(f, cue.morphStart - 2, cue.morphStart + 20);
  const backArmScale = 1 - smooth(f, cue.morphStart - 2, cue.morphStart + 18);
  const bodyMorph = smooth(f, cue.morphStart, cue.morphEnd - 6);
  const armWidth = RIG.armWidth * (1 - smooth(f, cue.morphEnd - 16, cue.morphEnd));

  // ---- legs (forward kinematics) ----
  const hip = lower(c.hip);
  const leg = (ph: number) => {
    const thigh = amp * deg(27) * Math.sin(ph);
    const knee = amp * deg(40) * Math.max(0, Math.cos(ph));
    const kneePt = limb(hip, c.dir * thigh, RIG.thigh * legScale);
    const ankle = limb(kneePt, c.dir * (thigh - knee), RIG.shin * legScale);
    const toe = add(ankle, v(c.dir * RIG.footLength * legScale, 0));
    return {hip, knee: kneePt, ankle, toe};
  };
  const frontLeg = leg(phase);
  const backLeg = leg(phase + Math.PI);

  // ---- back arm (FK swing, opposite to the front leg) ----
  const bs = upper(c.backShoulder);
  const swingB = amp * deg(24) * Math.sin(phase);
  const elbowB = limb(bs, c.dir * swingB, 150 * backArmScale);
  const handB = limb(elbowB, c.dir * (swingB + deg(14) + amp * deg(12)), 138 * backArmScale);

  // ---- front arm: walking swing, then IK reach to the handshake point ----
  const fs = upper(c.frontShoulder);
  const swingF = amp * deg(24) * Math.sin(phase + Math.PI);
  const l1 = 0.5 * Math.hypot(c.handTarget.x - c.frontShoulder.x, c.handTarget.y - c.frontShoulder.y) * 1.03;
  const l2 = l1;
  const fkElbow = limb(fs, c.dir * swingF, l1);
  const fkHand = limb(fkElbow, c.dir * (swingF + deg(16)), l2);
  const reach = interpolate(f, [cue.reachStart, cue.handsMeet], [0, 1], {...clamp, easing: ease.inOut});
  const target = v(c.handTarget.x, c.handTarget.y + pump(f));
  const handGoal = lerp(fkHand, target, reach);
  const ik = solveIK(fs, handGoal, l1, l2, true);

  return {
    c,
    amp,
    head: {...upper(v(c.head.cx, c.head.cy)), r: c.head.r},
    torsoShift: v(offset + lean, bob),
    bodyMorph,
    hip,
    frontLeg,
    backLeg,
    legScale,
    back: {s: bs, e: elbowB, h: handB, scale: backArmScale},
    front: {s: fs, e: ik.joint, h: ik.end, width: armWidth},
    groundX: c.hip.x + offset,
  };
};

const pts = (...p: Vec[]) => p.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ');

const Character: React.FC<{pose: Pose; frame: number}> = ({pose, frame}) => {
  const {c} = pose;
  const back = darker(c.color, 0.22);
  const limbStyle = (color: string, width: number) => ({
    fill: 'none',
    stroke: color,
    strokeWidth: width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  });
  const legW = RIG.legWidth * (0.6 + 0.4 * pose.legScale);
  const leg = (l: Pose['frontLeg'], color: string) =>
    pose.legScale > 0.01 ? <polyline points={pts(l.hip, l.knee, l.ankle, l.toe)} {...limbStyle(color, legW)} /> : null;

  const morphing = pose.bodyMorph > 0;
  const bodyPath = c.id === 'blue' ? MORPH.blueBody(pose.bodyMorph) : MORPH.orangeBody(pose.bodyMorph);

  return (
    <g>
      {/* soft contact shadow on the road */}
      <ellipse
        cx={pose.groundX + c.dir * 30}
        cy={c.hip.y + RIG.thigh + RIG.shin + RIG.legWidth / 2 + 4}
        rx={150}
        ry={20}
        fill="url(#contactShadow)"
        opacity={0.7 * pose.legScale}
      />
      {leg(pose.backLeg, back)}
      {pose.back.scale > 0.01 ? (
        <polyline points={pts(pose.back.s, pose.back.e, pose.back.h)} {...limbStyle(back, RIG.armWidth * (0.5 + 0.5 * pose.back.scale))} />
      ) : null}
      {leg(pose.frontLeg, c.color)}
      {/* torso -> logo body (shape morph) */}
      <g transform={morphing ? undefined : `translate(${pose.torsoShift.x} ${pose.torsoShift.y})`}>
        <path d={bodyPath} fill={c.color} />
      </g>
      <circle cx={pose.head.x} cy={pose.head.y} r={pose.head.r} fill={c.color} />
      {pose.front.width > 0.5 ? (
        <polyline points={pts(pose.front.s, pose.front.e, pose.front.h)} {...limbStyle(c.color, pose.front.width)} />
      ) : null}
      {c.id === 'blue' ? (
        frame >= cue.morphStart ? (
          <path d={MORPH.blueHand(pose.bodyMorph)} fill={c.color} />
        ) : (
          <circle cx={pose.front.h.x} cy={pose.front.h.y} r={RIG.handRadius} fill={c.color} />
        )
      ) : null}
    </g>
  );
};

/** Two half-circle arcs that draw the blue border upwards from the bottom. */
export const Ring: React.FC<{progress: number}> = ({progress}) => {
  if (progress <= 0) return null;
  const {cx, cy, inner, outer} = geo.ring;
  const r = (inner + outer) / 2;
  const w = outer - inner;
  const common = {
    fill: 'none',
    stroke: brand.colors.logoBlue,
    strokeWidth: w,
    pathLength: 1,
    strokeDasharray: `${progress} 1`,
  };
  return (
    <g>
      <path d={`M${cx},${cy + r} A${r},${r} 0 0 0 ${cx},${cy - r}`} {...common} />
      <path d={`M${cx},${cy + r} A${r},${r} 0 0 1 ${cx},${cy - r}`} {...common} />
    </g>
  );
};

export const CharacterLogoReveal: React.FC = () => {
  const frame = useCurrentFrame();
  const {width: W, height: H} = brand.video;
  const cy = brand.layout.logoY;
  const left = W / 2 - LOGO_PX / 2;
  const top = cy - LOGO_PX / 2;

  const blue = computePose(BLUE, frame);
  const orange = computePose(ORANGE, frame);

  // White background opens up from the centre of the logo, behind the handshake.
  const discFull = (geo.ring.inner + geo.ring.outer) / 2;
  const discR = interpolate(frame, [cue.discStart, cue.discStart + 16], [0, discFull], {...clamp, easing: ease.out});
  const ring = smooth(frame, cue.ringStart, cue.morphEnd);
  const lock = interpolate(frame, [cue.logoLock, cue.logoLock + 10], [0, 1], clamp);

  return (
    <AbsoluteFill>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{overflow: 'visible'}}>
        <defs>
          <radialGradient id="contactShadow">
            <stop offset="0" stopColor="#000" stopOpacity={0.55} />
            <stop offset="1" stopColor="#000" stopOpacity={0} />
          </radialGradient>
        </defs>
        <g transform={`translate(${left} ${top}) scale(${K})`}>
          {discR > 0 ? (
            <circle cx={geo.ring.cx} cy={geo.ring.cy} r={discR} fill="#FFFFFF" />
          ) : null}
          <Character pose={blue} frame={frame} />
          <Character pose={orange} frame={frame} />
          <Ring progress={ring} />
        </g>
      </svg>
      {lock > 0 ? (
        <Img
          src={staticFile(brand.logo.src)}
          style={{position: 'absolute', left, top, width: LOGO_PX, height: LOGO_PX, opacity: lock}}
        />
      ) : null}
    </AbsoluteFill>
  );
};
