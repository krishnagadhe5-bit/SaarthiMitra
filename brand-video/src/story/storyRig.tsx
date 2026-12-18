import React from 'react';
import {type CharacterDef, MORPH, RIG, darker} from '../components/CharacterLogoReveal';
import {type Vec, add, deg, lerp, limb, solveIK, v} from '../lib/rig';
import {type Key, T, ramp, track, trackVec, travelled} from './tracks';

/**
 * Story version of the logo characters: the same rig as the 8 s reveal
 * (head, torso, FK legs, two-bone IK arms), driven by keyframed "scripts"
 * so they can step out of a truck, gesture, carry things, bend, work, bow,
 * walk and shake hands, and finally morph into the logo.
 * Targets are in the character's own rest space (the logo pose); the walk
 * offset is added automatically.
 */
export type Script = {
  def: CharacterDef;
  offset: Key<number>[];
  lift?: Key<number>[];
  opacity?: Key<number>[];
  bend?: Key<number>[]; // degrees, leaning towards the facing direction
  headDrop?: Key<number>[]; // head nods down/forward (worry, bow)
  frontW?: Key<number>[]; // 0 = natural arm swing, 1 = follow frontTarget
  frontTarget?: Key<Vec>[];
  pump?: (f: number) => number; // handshake pump (vertical)
};

const rot = (p: Vec, c: Vec, a: number): Vec => {
  const s = Math.sin(a);
  const co = Math.cos(a);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return v(c.x + dx * co - dy * s, c.y + dx * s + dy * co);
};

export const poseAt = (sc: Script, f: number) => {
  const c = sc.def;
  const offset = track(sc.offset, f);
  const speed = Math.abs(offset - track(sc.offset, f - 1));
  const amp = Math.min(1, speed / 13);
  const phase = (travelled(sc.offset, f) / RIG.cycleLength) * Math.PI * 2;
  const lift = sc.lift ? track(sc.lift, f) : 0;
  const opacity = sc.opacity ? track(sc.opacity, f) : 1;
  const bend = c.dir * deg(sc.bend ? track(sc.bend, f) : 0);
  const headDrop = sc.headDrop ? track(sc.headDrop, f) : 0;

  const bob = -amp * 9 * Math.abs(Math.sin(phase));
  const lean = c.dir * amp * 10;
  const hip = v(c.hip.x + offset, c.hip.y + lift + bob * 0.6);
  const upper = (p: Vec) => rot(v(p.x + offset + lean, p.y + lift + bob), hip, bend);

  // Morph controls (shared story beats).
  const legScale = 1 - ramp(f, T.morphStart - 2, T.morphStart + 20);
  const backArmScale = 1 - ramp(f, T.morphStart - 2, T.morphStart + 18);
  const bodyMorph = ramp(f, T.morphStart, T.morphEnd - 6);
  const armWidth = RIG.armWidth * (1 - ramp(f, T.morphEnd - 16, T.morphEnd));

  // Legs (FK walk cycle driven by distance travelled, so feet don't skate).
  const leg = (ph: number) => {
    const thigh = amp * deg(27) * Math.sin(ph);
    const knee = amp * deg(40) * Math.max(0, Math.cos(ph));
    const kneePt = limb(hip, c.dir * thigh, RIG.thigh * legScale);
    const ankle = limb(kneePt, c.dir * (thigh - knee), RIG.shin * legScale);
    return {hip, knee: kneePt, ankle, toe: add(ankle, v(c.dir * RIG.footLength * legScale, 0))};
  };

  // Back arm: natural swing.
  const bs = upper(c.backShoulder);
  const swingB = amp * deg(24) * Math.sin(phase);
  const elbowB = limb(bs, c.dir * swingB + bend * 0.6, 150 * backArmScale);
  const handB = limb(elbowB, c.dir * (swingB + deg(14) + amp * deg(12)) + bend * 0.6, 138 * backArmScale);

  // Front arm: swing blended with a keyframed IK target.
  const fs = upper(c.frontShoulder);
  const l = 0.5 * Math.hypot(c.handTarget.x - c.frontShoulder.x, c.handTarget.y - c.frontShoulder.y) * 1.03;
  const swingF = amp * deg(24) * Math.sin(phase + Math.PI);
  const fkElbow = limb(fs, c.dir * swingF + bend * 0.6, l);
  const fkHand = limb(fkElbow, c.dir * (swingF + deg(16)) + bend * 0.6, l);
  const w = sc.frontW ? track(sc.frontW, f) : 0;
  const tgtLocal = sc.frontTarget ? trackVec(sc.frontTarget, f) : c.handTarget;
  const tgt = v(tgtLocal.x + offset, tgtLocal.y + lift + (sc.pump ? sc.pump(f) : 0));
  const ik = solveIK(fs, lerp(fkHand, tgt, w), l, l, true);

  const headLocal = v(c.head.cx + c.dir * headDrop * 0.5, c.head.cy + headDrop);
  return {
    c,
    offset,
    opacity,
    amp,
    phase,
    head: {...upper(headLocal), r: c.head.r},
    torsoTransform: `rotate(${(bend * 180) / Math.PI} ${hip.x} ${hip.y}) translate(${offset + lean} ${lift + bob})`,
    bodyMorph,
    hip,
    frontLeg: leg(phase),
    backLeg: leg(phase + Math.PI),
    legScale,
    back: {s: bs, e: elbowB, h: handB, scale: backArmScale},
    front: {s: fs, e: ik.joint, h: ik.end, width: armWidth},
    groundX: c.hip.x + offset,
  };
};

export type StoryPose = ReturnType<typeof poseAt>;

const pts = (...p: Vec[]) => p.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ');

export const StoryCharacter: React.FC<{pose: StoryPose; frame: number; groundY: number; shadow?: number}> = ({
  pose,
  frame,
  groundY,
  shadow = 1,
}) => {
  const {c} = pose;
  if (pose.opacity <= 0) return null;
  const back = darker(c.color, 0.22);
  const limbStyle = (color: string, width: number) => ({
    fill: 'none',
    stroke: color,
    strokeWidth: width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  });
  const legW = RIG.legWidth * (0.6 + 0.4 * pose.legScale);
  const leg = (lg: StoryPose['frontLeg'], color: string) =>
    pose.legScale > 0.01 ? <polyline points={pts(lg.hip, lg.knee, lg.ankle, lg.toe)} {...limbStyle(color, legW)} /> : null;
  const morphing = pose.bodyMorph > 0;
  const bodyPath = c.id === 'blue' ? MORPH.blueBody(pose.bodyMorph) : MORPH.orangeBody(pose.bodyMorph);

  return (
    <g opacity={pose.opacity}>
      <ellipse
        cx={pose.groundX + c.dir * 30}
        cy={groundY + 2}
        rx={150}
        ry={18}
        fill="url(#contactShadow)"
        opacity={0.7 * pose.legScale * shadow}
      />
      {leg(pose.backLeg, back)}
      {pose.back.scale > 0.01 ? (
        <polyline points={pts(pose.back.s, pose.back.e, pose.back.h)} {...limbStyle(back, RIG.armWidth * (0.5 + 0.5 * pose.back.scale))} />
      ) : null}
      {leg(pose.frontLeg, c.color)}
      <g transform={morphing ? undefined : pose.torsoTransform}>
        <path d={bodyPath} fill={c.color} />
      </g>
      <circle cx={pose.head.x} cy={pose.head.y} r={pose.head.r} fill={c.color} />
      {pose.front.width > 0.5 ? (
        <polyline points={pts(pose.front.s, pose.front.e, pose.front.h)} {...limbStyle(c.color, pose.front.width)} />
      ) : null}
      {c.id === 'blue' ? (
        frame >= T.morphStart ? (
          <path d={MORPH.blueHand(pose.bodyMorph)} fill={c.color} />
        ) : (
          <circle cx={pose.front.h.x} cy={pose.front.h.y} r={RIG.handRadius} fill={c.color} />
        )
      ) : null}
    </g>
  );
};
