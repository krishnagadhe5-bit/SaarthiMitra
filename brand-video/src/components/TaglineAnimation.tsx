import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {bodyFont} from '../brand/fonts';
import {clamp, cue, ease} from '../lib/timeline';

type Props = {
  text?: string;
  start?: number;
  y?: number;
  fontSize?: number;
  /** Words from this index on are shown in the logo orange (the "promise" half). */
  accentFromWord?: number;
};

/** Tagline revealed word by word: a short rise out of a soft blur. */
export const TaglineAnimation: React.FC<Props> = ({
  text = brand.tagline,
  start = cue.taglineStart,
  y = brand.layout.taglineY,
  fontSize = 50,
  accentFromWord = brand.taglineAccentFromWord,
}) => {
  const frame = useCurrentFrame();
  const words = text.split(' ');
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          top: y - fontSize * 0.6,
          left: brand.layout.safe.side,
          right: brand.layout.safe.side,
          textAlign: 'center',
          fontFamily: bodyFont,
          fontWeight: 500,
          fontSize,
          lineHeight: 1.2,
          letterSpacing: '0.01em',
          color: brand.colors.white,
          textShadow: '0 4px 24px rgba(0,0,0,0.6)',
        }}
      >
        {words.map((w, i) => {
          const s = start + i * 3.2;
          const p = interpolate(frame, [s, s + 14], [0, 1], {...clamp, easing: ease.out});
          return (
            <span
              key={i}
              style={{
                display: 'inline-block',
                marginRight: i < words.length - 1 ? '0.28em' : 0,
                opacity: p,
                transform: `translateY(${(1 - p) * 22}px)`,
                filter: p < 0.999 ? `blur(${(1 - p) * 8}px)` : undefined,
                color: i >= accentFromWord ? brand.colors.logoOrange : undefined,
              }}
            >
              {w}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
