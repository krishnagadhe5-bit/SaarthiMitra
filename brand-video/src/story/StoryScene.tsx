import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {brand} from '../brand/brand.config';
import geo from '../brand/logo-geometry.json';
import {BLUE, ORANGE} from '../components/CharacterLogoReveal';
import {type Vec, v} from '../lib/rig';
import {Phone, Pulse, RequestBubble, Signal, Toolbox, Wrench} from './Props';
import {story} from './story.config';
import {type Script, StoryCharacter, poseAt} from './storyRig';
import {Truck} from './Truck';
import {T, clamp, inOut, out, ramp} from './tracks';

const W = brand.video.width;
const H = brand.video.height;
const LOGO_PX = brand.logo.size;
const K = LOGO_PX / geo.size;
const G = story.world.groundY;
const ROAD_W = story.world.roadWidth;
const R = (geo.ring.inner + geo.ring.outer) / 2;

// ---------------------------------------------------------------- camera
// world -> screen:  X = 540 + (x - cx) * z,  Y = 960 + (y - cy) * z
type Cam = {cx: number; cy: number; z: number};
const FINAL: Cam = {cx: geo.ring.cx, cy: geo.ring.cy + (960 - brand.layout.logoY) / K, z: K};
const camKeys: [number, Cam][] = [
  [T.truckStop + 14, {cx: -120, cy: 470, z: 0.42}],
  [T.signalStart, {cx: -100, cy: 470, z: 0.43}],
  [T.signalArrive, {cx: 1350, cy: 470, z: 0.42}],
  [T.walkStart, {cx: 1350, cy: 470, z: 0.42}],
  [T.walkEnd, {cx: 300, cy: 490, z: 0.42}],
  [T.cameraIn, {cx: 330, cy: 520, z: 0.45}],
  [T.cameraInEnd, FINAL],
];

// Truck motion: cruises at constant speed, the engine sputters, it coasts to a stop.
const V0 = 42; // world units per frame
const COAST = (T.truckStop - T.sputterStart) * V0 * 0.5;
const truckFront = (f: number) => {
  if (f >= T.truckStop) return story.world.truckFrontX;
  if (f < T.sputterStart) return story.world.truckFrontX - COAST - V0 * (T.sputterStart - f);
  const tau = f - T.sputterStart;
  const dur = T.truckStop - T.sputterStart;
  return story.world.truckFrontX - COAST + V0 * tau - (V0 * tau * tau) / (2 * dur);
};

const keyedCam = (f: number): Cam => {
  const k = camKeys;
  if (f <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (f <= k[i][0]) {
      const [f0, a] = k[i - 1];
      const [f1, b] = k[i];
      const t = inOut((f - f0) / (f1 - f0));
      // Interpolate zoom in log space so the push-in feels even.
      const z = Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t);
      return {cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, z};
    }
  }
  return k[k.length - 1][1];
};

/** Tracking shot on the moving truck, settling into the keyed camera after it stops. */
const camAt = (f: number): Cam => {
  const keyed = keyedCam(f);
  const w = interpolate(f, [T.sputterStart, T.truckStop + 14], [0, 1], {...clamp, easing: inOut});
  const followX = truckFront(f) - 640;
  return {...keyed, cx: followX + (keyed.cx - followX) * w};
};

// ---------------------------------------------------------------- scripts
const pump = (f: number) => {
  if (f < T.handsMeet || f > T.shakeEnd) return 0;
  const t = (f - T.handsMeet) / (T.shakeEnd - T.handsMeet);
  return Math.sin(t * Math.PI * 4) * 13 * (1 - t);
};

const DRIVER_X = story.world.driverStandOffset;
const MECH_X0 = story.world.mechanicStartOffset;
const MECH_X1 = story.world.mechanicRepairOffset;
const TRUCK_X = story.world.truckFrontX;

// Toolbox handle positions (world).
const TOOLBOX_START = v(MECH_X0 + 560, G - 210);
const TOOLBOX_SET = v(MECH_X1 + 600, G - 210);
// Grille point the mechanic works on (world) and the repair strokes.
const GRILLE = v(TRUCK_X - 20, G - 520);
const grab = T.pickupStart + 7;
const release = T.toolDown + 4;
const strokes = (f: number) => {
  if (f < T.repairStart || f > T.repairEnd) return 0;
  const t = (f - T.repairStart) / (T.repairEnd - T.repairStart);
  return Math.sin(t * Math.PI * 2 * 3);
};

const driver: Script = {
  def: BLUE,
  offset: [
    [0, DRIVER_X],
    [T.meetWalkStart, DRIVER_X],
    [T.meetWalkEnd, 0],
  ],
  lift: [
    [T.driverOut, -110],
    [T.driverOut + 14, 0],
  ],
  opacity: [
    [T.driverOut, 0],
    [T.driverOut + 5, 1],
  ],
  bend: [
    [T.gratitude, 0],
    [T.gratitude + 8, 18],
    [T.gratitude + 15, 18],
    [T.gratitude + 22, 0],
  ],
  headDrop: [
    [T.worried, 0],
    [T.worried + 8, 16],
    [T.signalArrive, 16],
    [T.signalArrive + 8, 4],
    [T.headlightsOn, 4],
    [T.headlightsOn + 6, -6],
    [T.gratitude, -6],
    [T.gratitude + 8, 12],
    [T.gratitude + 22, 0],
  ],
  frontW: [
    [T.worried, 0],
    [T.worried + 8, 1],
    [T.meetWalkStart, 1],
    [T.meetWalkStart + 6, 0.3],
    [T.reachStart, 0.3],
    [T.handsMeet, 1],
  ],
  frontTarget: [
    [T.worried, v(300, 780)],
    [T.worried + 8, v(372, 205)], // hand to head: worried
    [T.worried + 12, v(360, 215)],
    [T.phoneUp, v(372, 205)],
    [T.phoneUp + 8, v(420, 330)], // phone in front of the face
    [T.signalArrive + 4, v(420, 330)],
    [T.signalArrive + 14, v(400, 520)], // waiting, phone at chest
    [T.gratitude, v(400, 520)],
    [T.gratitude + 8, v(330, 520)], // hand on heart: thank you
    [T.meetWalkStart, v(330, 520)],
    [T.meetWalkStart + 8, v(380, 700)],
    [T.reachStart, v(380, 700)],
    [T.handsMeet, BLUE.handTarget],
  ],
  pump,
};

const mechanic: Script = {
  def: ORANGE,
  offset: [
    [0, MECH_X0],
    [T.walkStart, MECH_X0],
    [T.walkEnd, MECH_X1],
    [T.meetWalkStart, MECH_X1],
    [T.meetWalkEnd, 0],
  ],
  bend: [
    [T.pickupStart, 0],
    [T.pickupStart + 7, 38],
    [T.pickupEnd - 5, 38],
    [T.pickupEnd, 0],
    [T.toolDown - 4, 0],
    [T.toolDown + 4, 34],
    [T.repairStart, 30],
    [T.repairEnd, 30],
    [T.repairEnd + 7, 0],
  ],
  headDrop: [
    [T.notify, 0],
    [T.notify + 5, -10],
    [T.pickupStart, -10],
    [T.pickupStart + 5, 0],
  ],
  frontW: [
    [T.pickupStart, 0],
    [T.pickupStart + 6, 1],
    [T.repairEnd + 6, 1],
    [T.repairEnd + 12, 0],
    [T.reachStart, 0],
    [T.handsMeet, 1],
  ],
  frontTarget: [
    [T.pickupStart, v(690, 790)],
    [grab, v(TOOLBOX_START.x - MECH_X0, TOOLBOX_START.y)],
    [T.pickupEnd - 5, v(TOOLBOX_START.x - MECH_X0, TOOLBOX_START.y)],
    [T.pickupEnd, v(650, 770)], // carrying
    [T.toolDown - 4, v(650, 770)],
    [release, v(TOOLBOX_SET.x - MECH_X1, TOOLBOX_SET.y)],
    [release + 3, v(TOOLBOX_SET.x - MECH_X1, TOOLBOX_SET.y)],
    [T.repairStart, v(GRILLE.x - MECH_X1, GRILLE.y)],
    [T.repairEnd, v(GRILLE.x - MECH_X1, GRILLE.y)],
    [T.repairEnd + 12, v(690, 790)],
    [T.reachStart, v(690, 790)],
    [T.handsMeet, ORANGE.handTarget],
  ],
  pump: (f) => pump(f) + strokes(f) * 22,
};

// ---------------------------------------------------------------- road
/** The highway, bent with curvature k around its bottom point; at k = 1/R it is the logo ring. */
const roadPath = (mu: number) => {
  // The highway curls into the ring: once off-screen trimming is done its
  // length equals the ring's circumference, so the bend angle is exactly
  // 2π·mu and the ends meet precisely at the logo ring when mu = 1.
  const k = mu / R;
  const r = k > 1e-6 ? 1 / k : Infinity;
  const L = Math.max(2 * Math.PI * R, 6200 - (6200 - 2 * Math.PI * R) * Math.min(mu / 0.12, 1));
  const by = G + ROAD_W / 2 + (geo.ring.cy + R - (G + ROAD_W / 2)) * mu;
  const bx = geo.ring.cx;
  const n = 240;
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const u = -L / 2 + (L * i) / n;
    let x: number;
    let y: number;
    if (k < 1e-6) {
      x = bx + u;
      y = by;
    } else {
      const th = k * u;
      x = bx + Math.sin(th) / k;
      y = by - (1 - Math.cos(th)) / k;
    }
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  const width = ROAD_W + (geo.ring.outer - geo.ring.inner - ROAD_W) * mu;
  return {d: `M${pts.join(' L')}`, width, innerBottom: by - width / 2, cy: by - r, innerR: r - width / 2};
};

const mixHex = (a: string, b: string, t: number) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

// ---------------------------------------------------------------- scene
export const StoryScene: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const cam = camAt(frame);
  // Final logo polish: a gentle settle as the ring closes (ripple + sheen below).
  const settle =
    1 +
    0.035 * Math.sin(Math.PI * interpolate(frame, [T.roadBendEnd - 10, T.logoLock + 16], [0, 1], {...clamp, easing: inOut}));
  const world = `translate(540 ${brand.layout.logoY}) scale(${settle}) translate(-540 ${-brand.layout.logoY}) translate(${540 - cam.cx * cam.z} ${960 - cam.cy * cam.z}) scale(${cam.z})`;

  // Truck: rolls in, sputters, stalls.
  // Cruising rumble, then irregular sputter jolts as the engine dies.
  const cruise = frame < T.sputterStart ? Math.sin(frame * 2.7) * 2 : 0;
  const sputter =
    frame >= T.sputterStart && frame < T.truckStop + 3
      ? (Math.sin(frame * 2.3) * 9 + Math.sin(frame * 5.1) * 5) * (Math.floor(frame / 4) % 2 === 0 ? 1 : 0.3)
      : 0;
  const truckX = truckFront(frame);
  const restart = frame > T.headlightsOn - 4 && frame < T.headlightsOn + 10 ? Math.sin(frame * 3.1) * 4 * (1 - ramp(frame, T.headlightsOn, T.headlightsOn + 10)) : 0;
  const idle = frame > T.headlightsOn && frame < T.propsOut + 12 ? Math.sin(frame * 2.9) * 1.6 : 0;
  const hazardOn = frame >= T.truckStop && frame < T.headlightsOn && Math.floor((frame - T.truckStop) / 10) % 2 === 0;
  const propsOut = ramp(frame, T.propsOut, T.propsOut + 18);
  const truck = {
    x: truckX - propsOut * 260,
    groundY: G,
    wheelAngle: (truckX - TRUCK_X) / 112,
    bodyDy: cruise + sputter + restart + idle,
    door: ramp(frame, T.doorOpen, T.doorOpen + 5) * (1 - ramp(frame, T.doorClose, T.doorClose + 6)),
    hazard: hazardOn,
    headlights: ramp(frame, T.headlightsOn, T.headlightsOn + 5, out) * (1 - propsOut),
    opacity: 1 - propsOut,
  };

  const dp = poseAt(driver, frame);
  const mp = poseAt(mechanic, frame);

  // Phone: appears in the driver's hand, put away before the thank-you.
  const phoneScale = ramp(frame, T.phoneUp + 2, T.phoneUp + 9, out) * (1 - ramp(frame, T.gratitude - 6, T.gratitude + 2));
  const phoneGlow = frame >= T.tap ? 1 : 0.2;
  const phoneAt = v(dp.front.h.x + 10, dp.front.h.y - 10);
  // Request: pulse at the phone, trace along the highway, received by the mechanic.
  const mechHead = v(mp.head.x, mp.head.y);
  const signalPath: Vec[] = [phoneAt, v(phoneAt.x + 120, G + ROAD_W / 2), v(mechHead.x - 260, G + ROAD_W / 2), v(mechHead.x - 60, mechHead.y - 170)];
  const signalT = interpolate(frame, [T.signalStart, T.signalArrive], [0, 1], {...clamp, easing: inOut});
  const signalFade = 1 - ramp(frame, T.signalArrive + 6, T.signalArrive + 18);
  const bubbleScale =
    spring({frame: frame - T.notify, fps, config: {damping: 13, stiffness: 160}}) * (1 - ramp(frame, T.pickupStart + 2, T.pickupStart + 10));

  // Toolbox position.
  let tb = TOOLBOX_START;
  let tilt = 0;
  if (frame >= grab && frame < release) {
    tb = mp.front.h;
    tilt = Math.sin(mp.phase) * 5 * mp.amp;
  } else if (frame >= release) {
    tb = TOOLBOX_SET;
  }
  const tbOpacity = 1 - propsOut;
  const wrenchOn = ramp(frame, T.repairStart - 4, T.repairStart + 2) * (1 - ramp(frame, T.repairEnd, T.repairEnd + 5));

  // Story world fades out around the logo; road bends into the ring.
  const roadMu = ramp(frame, T.roadBendStart, T.roadBendEnd);
  const road = roadPath(roadMu);
  const roadColor = mixHex('#1A2232', brand.colors.logoBlue, ramp(frame, T.roadBendStart, T.roadBendEnd - 8));
  const backdrop = 1 - ramp(frame, T.cameraIn, T.morphStart + 10);
  // White background opens from the centre as the road closes into the ring.
  const discGrow = interpolate(frame, [T.discStart, T.roadBendEnd], [0, 1], {...clamp, easing: out});
  // Concentric with the final ring, never past the road's inner edge below the hands.
  const discR = Math.max(0, Math.min(geo.ring.inner + 2, road.innerBottom - geo.ring.cy)) * discGrow;
  // As the curl tightens, a second disc fills the curling ring's own interior so
  // no dark crescent shows between the white background and the ring.
  const fill2 = interpolate(roadMu, [0.7, 0.95], [0, 1], {...clamp, easing: inOut});
  const disc2R = fill2 > 0 ? (road.innerR + 2) * fill2 : 0;
  const lock = interpolate(frame, [T.logoLock, T.logoLock + 10], [0, 1], clamp);
  const groundShadow = 1 - ramp(frame, T.morphStart - 4, T.morphStart + 8);

  // Distant hills (parallax).
  const hills = (par: number, base: number, amp: number, color: string, seed: number) => {
    const ox = cam.cx * (1 - par);
    const p: string[] = [];
    for (let x = -4200; x <= 5200; x += 120) {
      const y = base - amp * (0.55 + 0.45 * Math.sin(x / 610 + seed) * Math.cos(x / 1450 + seed * 2));
      p.push(`${x},${y}`);
    }
    return <polygon points={`-4200,${G} ${p.join(' ')} 5200,${G}`} transform={`translate(${ox} 0)`} fill={color} />;
  };

  const ripple = (delay: number, color: string, width: number) => {
    const t = interpolate(frame, [T.logoLock + delay, T.logoLock + delay + 30], [0, 1], clamp);
    if (t <= 0 || t >= 1) return null;
    const rr = LOGO_PX / 2 + 6 + out(t) * 150;
    return <circle cx={540} cy={brand.layout.logoY} r={rr} fill="none" stroke={color} strokeWidth={width * (1 - t)} opacity={0.55 * (1 - t)} />;
  };
  const sheenT = interpolate(frame, [T.logoLock + 4, T.logoLock + 32], [0, 1], {...clamp, easing: inOut});
  const sheenOn = sheenT > 0 && sheenT < 1;
  const logoPx = LOGO_PX * settle;
  const lockedLeft = 540 - logoPx / 2;
  const lockedTop = brand.layout.logoY - logoPx / 2;

  return (
    <AbsoluteFill style={{backgroundColor: brand.colors.navy}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#05080F" />
            <stop offset="0.55" stopColor="#0E1830" />
            <stop offset="1" stopColor="#05080F" />
          </linearGradient>
          <radialGradient id="contactShadow">
            <stop offset="0" stopColor="#000" stopOpacity={0.6} />
            <stop offset="1" stopColor="#000" stopOpacity={0} />
          </radialGradient>
          <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#FFF1D6" stopOpacity={0.5} />
            <stop offset="1" stopColor="#FFF1D6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill="url(#sky)" />
        <g transform={world}>
          {/* backdrop: hills, road shoulder */}
          <g opacity={backdrop}>
            {hills(0.3, G - 120, 520, '#0D1526', 1.3)}
            {hills(0.55, G - 40, 300, '#101A2D', 4.1)}
            <rect x={-6000} y={G + ROAD_W} width={14000} height={3000} fill="#060A12" />
            <rect x={-6000} y={G - 6} width={14000} height={6} fill="#2B364A" />
          </g>
          {/* the highway (later: the blue ring) */}
          <path d={road.d} fill="none" stroke={roadColor} strokeWidth={road.width} strokeLinecap="butt" />
          <path
            d={road.d}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={10}
            strokeDasharray="120 110"
            opacity={0.55 * (1 - ramp(frame, T.roadBendStart, T.roadBendStart + 14))}
          />
          {/* white logo background opens behind the handshake */}
          {discR > 0 ? <circle cx={geo.ring.cx} cy={geo.ring.cy} r={discR} fill="#FFFFFF" /> : null}
          {disc2R > 0 ? <circle cx={geo.ring.cx} cy={road.cy} r={disc2R} fill="#FFFFFF" /> : null}

          <Truck s={truck} />
          <Toolbox x={tb.x} y={tb.y} tilt={tilt} opacity={tbOpacity} />

          <StoryCharacter pose={dp} frame={frame} groundY={G} shadow={groundShadow} />
          <Phone at={phoneAt} scale={phoneScale} glow={phoneGlow} />
          <Pulse at={phoneAt} t={interpolate(frame, [T.tap, T.tap + 20], [0, 1], clamp)} color={brand.colors.logoBlue} />
          <Signal path={signalPath} t={signalT} fade={signalFade} />
          <StoryCharacter pose={mp} frame={frame} groundY={G} shadow={groundShadow} />
          <Wrench at={mp.front.h} angle={180 + strokes(frame) * 25} opacity={wrenchOn} />
          <Pulse at={v(mechHead.x, mechHead.y - 40)} t={interpolate(frame, [T.notify, T.notify + 20], [0, 1], clamp)} color={brand.colors.logoOrange} />
          <RequestBubble at={v(mechHead.x - 40, mechHead.y - 130)} scale={bubbleScale} />
          {/* ring drawn on top so the bodies tuck under it exactly like the logo */}
          {roadMu >= 1 ? (
            <circle cx={geo.ring.cx} cy={geo.ring.cy} r={R} fill="none" stroke={brand.colors.logoBlue} strokeWidth={geo.ring.outer - geo.ring.inner} />
          ) : null}
        </g>
      </svg>
      {/* always mounted (invisible until the lock) so it is decoded long before it appears */}
      <Img src={staticFile(brand.logo.src)} style={{position: 'absolute', left: lockedLeft, top: lockedTop, width: logoPx, height: logoPx, opacity: lock}} />
      {sheenOn ? (
        <div
          style={{
            position: 'absolute',
            left: lockedLeft,
            top: lockedTop,
            width: logoPx,
            height: logoPx,
            borderRadius: '50%',
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: -LOGO_PX * 0.5,
              left: interpolate(sheenT, [0, 1], [-LOGO_PX * 0.9, LOGO_PX * 1.3]),
              width: LOGO_PX * 0.45,
              height: LOGO_PX * 2,
              transform: 'rotate(22deg)',
              background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.32) 50%, rgba(255,255,255,0) 100%)',
            }}
          />
        </div>
      ) : null}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {ripple(0, brand.colors.logoBlue, 6)}
        {ripple(6, brand.colors.logoOrange, 4)}
      </svg>
    </AbsoluteFill>
  );
};

