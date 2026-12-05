import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {displayFont} from '../brand/fonts';
import {clamp, cue, ease} from '../lib/timeline';

type Props = {
  text?: string;
  /** Frame the reveal starts. */
  start?: number;
  /** Frame an optional orange light sweep starts (omit for no sweep). */
  sweepStart?: number;
  y?: number;
  fontSize?: number;
};

/**
 * Brand name reveal: letters rise in from a soft blur while the tracking
 * tightens from wide to final. A thin orange rule grows underneath.
 * An optional orange light sweep can be enabled with `sweepStart`.
 */
export const BrandTypography: React.FC<Props> = ({
  text = brand.name,
  start = cue.nameStart,
  sweepStart,
  y = brand.layout.nameY,
  fontSize = 112,
}) => {
  const frame = useCurrentFrame();
  const c = brand.colors;
  const letters = text.split('');

  const spacing = interpolate(frame, [start, start + 38], [0.42, 0.035], {...clamp, easing: ease.out});
  const sweep =
    sweepStart === undefined
      ? 0
      : interpolate(frame, [sweepStart, sweepStart + 26], [-60, 160], {...clamp, easing: ease.inOut});
  const sweepVisible = sweepStart !== undefined && frame >= sweepStart && frame <= sweepStart + 27;
  const rule = interpolate(frame, [start + 18, start + 44], [0, 1], {...clamp, easing: ease.out});

  const textStyle: React.CSSProperties = {
    fontFamily: displayFont,
    fontWeight: 600,
    fontSize,
    lineHeight: 1,
    letterSpacing: `${spacing}em`,
    // Optical correction: letter-spacing adds space after the last letter.
    marginRight: `-${spacing}em`,
    whiteSpace: 'nowrap',
  };

  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          top: y - fontSize / 2,
          width: '100%',
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div style={{position: 'relative'}}>
          <div style={{...textStyle, color: c.white, textShadow: '0 6px 30px rgba(0,0,0,0.55)'}}>
            {letters.map((ch, i) => {
              const s = start + i * 1.3;
              const p = interpolate(frame, [s, s + 16], [0, 1], {...clamp, easing: ease.out});
              return (
                <span
                  key={i}
                  style={{
                    display: 'inline-block',
                    opacity: p,
                    transform: `translateY(${(1 - p) * 34}px)`,
                    filter: p < 0.999 ? `blur(${(1 - p) * 10}px)` : undefined,
                  }}
                >
                  {ch}
                </span>
              );
            })}
          </div>
          {sweepVisible ? (
            <div
              aria-hidden
              style={{
                ...textStyle,
                position: 'absolute',
                inset: 0,
                color: 'transparent',
                backgroundImage: `linear-gradient(100deg, transparent 0%, transparent 38%, ${c.orange} 46%, #FFE6CC 50%, ${c.orange} 54%, transparent 62%, transparent 100%)`,
                backgroundSize: '250% 100%',
                backgroundPosition: `${100 - sweep}% 0`,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
              }}
            >
              {text}
            </div>
          ) : null}
        </div>
      </div>
      {/* Orange rule */}
      <div
        style={{
          position: 'absolute',
          top: y + fontSize * 0.62,
          left: brand.video.width / 2 - 150 * rule,
          width: 300 * rule,
          height: 3,
          borderRadius: 2,
          background: `linear-gradient(90deg, transparent, ${c.logoOrange}, transparent)`,
          opacity: rule,
        }}
      />
    </AbsoluteFill>
  );
};
