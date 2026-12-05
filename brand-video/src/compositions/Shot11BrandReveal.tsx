import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {AudioMix} from '../components/AudioMix';
import {BrandTypography} from '../components/BrandTypography';
import {CharacterLogoReveal} from '../components/CharacterLogoReveal';
import {EndCard} from '../components/EndCard';
import {HighwayBackground} from '../components/HighwayBackground';
import {SafeZoneOverlay} from '../components/SafeZoneOverlay';
import {TaglineAnimation} from '../components/TaglineAnimation';
import {clamp, cue} from '../lib/timeline';

export type Shot11Props = {
  showSafeZones: boolean;
  withAudio: boolean;
};

/**
 * Shot 11: final brand reveal of the SaarthiMitra commercial.
 *  0-1 s  dark highway only
 *  1-3 s  the blue and the orange person walk in from the left and right
 *  3-4 s  they meet in the centre and shake hands
 *  4-6 s  still holding hands, they morph into the logo; white background and
 *         blue border form around them
 *  6-8 s  brand name, tagline, COMING SOON, hold
 */
export const Shot11BrandReveal: React.FC<Shot11Props> = ({showSafeZones, withAudio}) => {
  const frame = useCurrentFrame();
  // Slow continuous push-in on the background for a filmic feel.
  const drift = interpolate(frame, [0, 240], [1.0, 1.04]);
  // Dim the road slightly behind the logo and end card so they stay readable.
  const dim = interpolate(frame, [cue.morphStart, cue.nameStart + 10], [0, 1], clamp);

  return (
    <AbsoluteFill style={{backgroundColor: brand.colors.navy}}>
      <AbsoluteFill style={{transform: `scale(${drift})`}}>
        <HighwayBackground dim={dim} />
      </AbsoluteFill>
      <CharacterLogoReveal />
      <BrandTypography />
      <TaglineAnimation />
      <EndCard />
      {withAudio ? <AudioMix /> : null}
      {showSafeZones ? <SafeZoneOverlay /> : null}
    </AbsoluteFill>
  );
};
