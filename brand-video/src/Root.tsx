import React from 'react';
import {Composition, Folder, Still} from 'remotion';
import {brand} from './brand/brand.config';
import {Shot11BrandReveal, type Shot11Props} from './compositions/Shot11BrandReveal';
import {DURATION_IN_FRAMES, FPS} from './lib/timeline';
import {Shot11BrandStory, type Shot11StoryProps} from './compositions/Shot11BrandStory';
import {story} from './story/story.config';
import {Cover01} from './reel/Cover01';
import {REEL_FRAMES, Reel01, type Reel01Props} from './reel/Reel01';

export const RemotionRoot: React.FC = () => {
  return (
    <Folder name="SaarthiMitra">
      {/* Reel 01: full 13-beat Instagram commercial */}
      <Composition id="Reel01" component={Reel01} durationInFrames={REEL_FRAMES} fps={30} width={1080} height={1920}
        defaultProps={{subtitles: true, withAudio: true, showSafeZones: false} satisfies Reel01Props} />
      <Still id="Reel01-Cover" component={Cover01} width={1080} height={1920} />
      <Composition id="Reel01-NoSubtitles" component={Reel01} durationInFrames={REEL_FRAMES} fps={30} width={1080} height={1920}
        defaultProps={{subtitles: false, withAudio: true, showSafeZones: false} satisfies Reel01Props} />
      <Composition id="Reel01-SafeZones" component={Reel01} durationInFrames={REEL_FRAMES} fps={30} width={1080} height={1920}
        defaultProps={{subtitles: true, withAudio: false, showSafeZones: true} satisfies Reel01Props} />
      {/* v2: 15 s story "From Breakdown to Brotherhood" */}
      <Composition
        id="Shot11BrandStory"
        component={Shot11BrandStory}
        durationInFrames={story.durationSec * FPS}
        fps={FPS}
        width={brand.video.width}
        height={brand.video.height}
        defaultProps={{showSafeZones: false, withAudio: true} satisfies Shot11StoryProps}
      />
      <Composition
        id="Shot11BrandStory-SafeZones"
        component={Shot11BrandStory}
        durationInFrames={story.durationSec * FPS}
        fps={FPS}
        width={brand.video.width}
        height={brand.video.height}
        defaultProps={{showSafeZones: true, withAudio: false} satisfies Shot11StoryProps}
      />
      {/* v1 backup: 8 s character reveal */}
      <Composition
        id="Shot11BrandReveal"
        component={Shot11BrandReveal}
        durationInFrames={DURATION_IN_FRAMES}
        fps={FPS}
        width={brand.video.width}
        height={brand.video.height}
        defaultProps={{showSafeZones: false, withAudio: true} satisfies Shot11Props}
      />
      {/* Same shot with the Instagram safe-zone guides, for checking layout in Studio. */}
      <Composition
        id="Shot11BrandReveal-SafeZones"
        component={Shot11BrandReveal}
        durationInFrames={DURATION_IN_FRAMES}
        fps={FPS}
        width={brand.video.width}
        height={brand.video.height}
        defaultProps={{showSafeZones: true, withAudio: false} satisfies Shot11Props}
      />
    </Folder>
  );
};
