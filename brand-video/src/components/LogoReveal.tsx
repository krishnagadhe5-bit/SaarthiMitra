import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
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

/** Glide in fast, then slow right down as the hands meet. */
const joinEase = Easing.bezier(0.2, 0.75, 0.25, 1);

/**
 * Horizontal offset of the halves at a (possibly fractional) frame:
 * starts fully off-screen, reaches 0 exactly at the join.
 */
const halfOffset = (frame: number) => {
  const travel = brand.video.width / 2 + brand.logo.size * 0.6;
  return interpolate(frame, [cue.halvesEnter, cue.convergeAt], [travel, 0], {...clamp, easing: joinEase});
};

const MOTION_BLUR_GHOSTS = 4;

/**
 * "Handshake" logo reveal.
 * The official badge is split vertically: the left half carries the blue
 * person, the right half the orange person. They slide in from the screen
 * edges and meet in the centre, where the two people join hands. At that
 * moment the pieces are swapped for the untouched original logo, with a
 * controlled flash, one thin ring and a small scale settle.
 * The logo is only ever moved and uniformly scaled, never recoloured.
 */
export const LogoReveal: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = brand.colors;
  const size = brand.logo.size;
  const join = cue.convergeAt;
  const joined = frame >= join;

  // Small settle after the hands meet.
  const settle = spring({frame: frame - join, fps, config: {damping: 12, stiffness: 170}});
  const scale = joined ? interpolate(settle, [0, 1], [1.05, 1]) : 1;

  // Impact flash: quick in, slower out. Peak kept below full white.
  const flash = interpolate(frame, [join - 2, join + 1, join + 18], [0, 0.6, 0], clamp);
  const ringP = interpolate(frame, [join, join + 28], [0, 1], {...clamp, easing: ease.out});
  const ringR = interpolate(ringP, [0, 1], [size * 0.5, size * 1.35]);
  const ringA = interpolate(ringP, [0, 0.15, 1], [0, 0.55, 0]);
  // Soft halo behind the logo that settles to a restrained level.
  const halo = interpolate(frame, [join - 6, join + 8, join + 50], [0, 0.85, 0.38], clamp);
  const shadow = interpolate(frame, [join, join + 10], [0, 1], clamp);

  const cy = logoCenterY(frame);
  const cx = brand.video.width / 2;
  const box: React.CSSProperties = {
    position: 'absolute',
    left: cx - size / 2,
    top: cy - size / 2,
    width: size,
    height: size,
  };

  const halves = (f: number, opacity: number, key: string) => {
    const dx = halfOffset(f);
    const s = brand.logo.split;
    const piece = (src: string, x: number) => (
      <Img key={src} src={staticFile(src)} style={{...box, transform: `translateX(${x}px)`}} />
    );
    return (
      <AbsoluteFill key={key} style={{opacity}}>
        {piece(s.leftBase, -dx)}
        {piece(s.rightBase, dx)}
        {piece(s.leftFigure, -dx)}
        {piece(s.rightFigure, dx)}
      </AbsoluteFill>
    );
  };

  // Motion blur: a few faint copies at sub-frame earlier positions, only
  // while the halves are moving fast.
  const speed = Math.abs(halfOffset(frame) - halfOffset(frame - 1));
  const ghosts =
    !joined && frame >= cue.halvesEnter && speed > 4
      ? new Array(MOTION_BLUR_GHOSTS)
          .fill(0)
          .map((_, i) => halves(frame - ((i + 1) / MOTION_BLUR_GHOSTS) * 0.9, 0.22 * (1 - i / MOTION_BLUR_GHOSTS), `g${i}`))
      : null;

  return (
    <AbsoluteFill>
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

      {frame >= cue.halvesEnter && !joined ? (
        <>
          {ghosts}
          {halves(frame, 1, 'main')}
        </>
      ) : null}

      {joined ? (
        <Img
          src={staticFile(brand.logo.src)}
          style={{
            ...box,
            transform: `scale(${scale})`,
            borderRadius: '50%',
            boxShadow: `0 20px 60px rgba(0,0,0,${0.45 * shadow})`,
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
