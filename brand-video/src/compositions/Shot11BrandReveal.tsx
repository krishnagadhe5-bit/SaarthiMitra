import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {brand} from '../brand/brand.config';
import {AudioMix} from '../components/AudioMix';
import {BrandTypography} from '../components/BrandTypography';
import {CinematicParticles} from '../components/CinematicParticles';
import {EndCard} from '../components/EndCard';
import {HighwayBackground} from '../components/HighwayBackground';
import {LightTrails} from '../components/LightTrails';
import {LogoParticleBurst} from '../components/LogoParticleBurst';
import {LogoReveal} from '../components/LogoReveal';
import {SafeZoneOverlay} from '../components/SafeZoneOverlay';
import {TaglineAnimation} from '../components/TaglineAnimation';
import {clamp, cue} from '../lib/timeline';

export type Shot11Props = {
  showSafeZones: boolean;
  withAudio: boolean;
};

/**
 * Shot 11: final brand reveal of the SaarthiMitra commercial.
 *  0-2 s  highway, particles, orange light trails moving to the centre
 *  2-4 s  trails converge, logo impact reveal with blue/orange particle burst
 *  4-6 s  brand name with tracking animation and light sweep
 *  6-8 s  tagline, COMING SOON, hold
 */
export const Shot11BrandReveal: React.FC<Shot11Props> = ({showSafeZones, withAudio}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  // Subtle camera "punch" on the impact: a 2.5% push that settles with a spring.
  const punch = spring({frame: frame - cue.convergeAt, fps, config: {damping: 11, stiffness: 160}});
  const camScale = 1 + 0.025 * Math.sin(Math.min(punch, 1) * Math.PI) * (frame >= cue.convergeAt ? 1 : 0);
  // Slow continuous push-in for a filmic feel.
  const drift = interpolate(frame, [0, 240], [1.0, 1.04]);
  // Dim the world behind the end card so text stays readable.
  const dim = interpolate(frame, [cue.nameStart, cue.taglineStart + 10], [0, 1], clamp);
  const particleFade = interpolate(frame, [cue.taglineStart, cue.taglineStart + 30], [1, 0.35], clamp);

  const trailFade = interpolate(frame, [cue.taglineStart - 10, cue.taglineStart + 20], [1, 0.35], clamp);

  return (
    <AbsoluteFill style={{backgroundColor: brand.colors.navy}}>
      <AbsoluteFill style={{transform: `scale(${camScale * drift})`}}>
        <HighwayBackground dim={dim} />
        <CinematicParticles opacity={particleFade} />
        <LightTrails opacity={trailFade} />
      </AbsoluteFill>
      <LogoParticleBurst />
      <LogoReveal />
      <BrandTypography />
      <TaglineAnimation />
      <EndCard />
      {withAudio ? <AudioMix /> : null}
      {showSafeZones ? <SafeZoneOverlay /> : null}
    </AbsoluteFill>
  );
};
