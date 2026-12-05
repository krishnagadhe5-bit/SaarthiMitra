import React from 'react';
import {Composition, Folder} from 'remotion';
import {brand} from './brand/brand.config';
import {Shot11BrandReveal, type Shot11Props} from './compositions/Shot11BrandReveal';
import {DURATION_IN_FRAMES, FPS} from './lib/timeline';
import {Shot11BrandStory, type Shot11StoryProps} from './compositions/Shot11BrandStory';
import {story} from './story/story.config';

export const RemotionRoot: React.FC = () => {
  return (
    <Folder name="SaarthiMitra">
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
