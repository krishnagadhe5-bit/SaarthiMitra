import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {bodyFont} from '../brand/fonts';
import {clamp, cue, ease} from '../lib/timeline';

type Props = {
  comingSoon?: string;
  disclosure?: string;
  comingSoonStart?: number;
  disclosureStart?: number;
  disclosureSize?: number;
  disclosureColor?: string;
};

/**
 * Final end card: "COMING SOON" framed by two thin rules, and the legal-style
 * disclosure line in steel grey. Sized for comfortable reading on a phone.
 */
export const EndCard: React.FC<Props> = ({
  comingSoon = brand.comingSoon,
  disclosure = brand.disclosure,
  comingSoonStart = cue.comingSoonStart,
  disclosureStart = cue.disclosureStart,
  disclosureSize = 32,
  disclosureColor,
}) => {
  const frame = useCurrentFrame();
  const c = brand.colors;
  const cs = interpolate(frame, [comingSoonStart, comingSoonStart + 16], [0, 1], {
    ...clamp,
    easing: ease.out,
  });
  const tracking = interpolate(cs, [0, 1], [0.7, 0.42]);
  const lines = interpolate(frame, [comingSoonStart + 4, comingSoonStart + 22], [0, 1], {
    ...clamp,
    easing: ease.out,
  });
  const ds = interpolate(frame, [disclosureStart, disclosureStart + 14], [0, 1], {
    ...clamp,
    easing: ease.out,
  });

  return (
    <AbsoluteFill style={{fontFamily: bodyFont}}>
      <div
        style={{
          position: 'absolute',
          top: brand.layout.comingSoonY - 22,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 28,
          opacity: cs,
        }}
      >
        <div style={{width: 90 * lines, height: 2, background: `linear-gradient(90deg, transparent, ${c.logoOrange})`}} />
        <div
          style={{
            fontWeight: 600,
            fontSize: 42,
            lineHeight: 1,
            color: c.logoOrange,
            letterSpacing: `${tracking}em`,
            marginRight: `-${tracking}em`,
            whiteSpace: 'nowrap',
          }}
        >
          {comingSoon}
        </div>
        <div style={{width: 90 * lines, height: 2, background: `linear-gradient(270deg, transparent, ${c.logoOrange})`}} />
      </div>
      {disclosure ? (
      <div
        style={{
          position: 'absolute',
          top: brand.layout.disclosureY - 18,
          left: brand.layout.safe.side,
          right: brand.layout.safe.side,
          textAlign: 'center',
          fontWeight: 400,
          fontSize: disclosureSize,
          lineHeight: 1.2,
          color: disclosureColor ?? c.steel,
          opacity: ds,
          transform: `translateY(${(1 - ds) * 10}px)`,
        }}
      >
        {disclosure}
      </div>
      ) : null}
    </AbsoluteFill>
  );
};
