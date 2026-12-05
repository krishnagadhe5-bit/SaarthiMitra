import React from 'react';
import {AbsoluteFill} from 'remotion';
import {BrandTypography} from '../components/BrandTypography';
import {SafeZoneOverlay} from '../components/SafeZoneOverlay';
import {TaglineAnimation} from '../components/TaglineAnimation';
import {StoryAudio} from '../story/StoryAudio';
import {StoryScene} from '../story/StoryScene';
import {story} from '../story/story.config';
import {T} from '../story/tracks';

export type Shot11StoryProps = {
  showSafeZones: boolean;
  withAudio: boolean;
};

/**
 * Shot 11 v2: "From Breakdown to Brotherhood" (15 s).
 * A truck breaks down, the driver (blue) requests help, the mechanic (orange)
 * receives it, walks over and repairs the truck; they shake hands, and that
 * handshake becomes the SaarthiMitra logo while the highway curves into its
 * ring. Name and tagline follow, then a ~3 s hold.
 */
export const Shot11BrandStory: React.FC<Shot11StoryProps> = ({showSafeZones, withAudio}) => (
  <AbsoluteFill>
    <StoryScene />
    <BrandTypography start={T.nameStart} />
    <TaglineAnimation text={story.tagline} start={T.taglineStart} accentFromWord={story.taglineAccentFromWord} />
    {withAudio ? <StoryAudio /> : null}
    {showSafeZones ? <SafeZoneOverlay /> : null}
  </AbsoluteFill>
);
