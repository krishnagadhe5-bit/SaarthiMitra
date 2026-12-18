import React from 'react';
import {Html5Audio, Sequence, interpolate, staticFile, useVideoConfig} from 'remotion';
import {brand} from '../brand/brand.config';
import {story} from './story.config';
import {T, clamp} from './tracks';

type Cue = {src: string; at: number; volume: number; frames?: number; name: string};

/** Every story sound, placed on the story beats so retiming the beats retimes the audio. */
export const storyCues = (): Cue[] => {
  const a = story.audio;
  return [
    // 0 s: engine running, sputters at sputterStart, dies at truckStop (built into the file).
    {name: 'Engine drive + stall', src: a.engineStall, at: 0, volume: 0.55},
    {name: 'Hazard ticks', src: a.hazard, at: T.truckStop, volume: 0.25, frames: T.headlightsOn - T.truckStop},
    {name: 'Door open', src: a.door, at: T.doorOpen, volume: 0.35},
    {name: 'Door close', src: a.door, at: T.doorClose, volume: 0.45},
    {name: 'Phone tap + send', src: a.phoneSend, at: T.tap, volume: 0.5},
    {name: 'Notification', src: a.notification, at: T.notify, volume: 0.55},
    {name: 'Toolbox down', src: a.door, at: T.toolDown + 3, volume: 0.25},
    {name: 'Repair', src: a.repair, at: T.repairStart, volume: 0.4},
    // The engine catches 0.5 s into the file, timed with the truck shake and headlights.
    {name: 'Engine start', src: a.engineStart, at: T.headlightsOn - 16, volume: 0.5},
    {name: 'Reveal whoosh', src: a.revealWhoosh, at: T.roadBendStart, volume: 0.35},
    {name: 'Reveal impact', src: a.revealImpact, at: T.logoLock - 2, volume: 0.38},
    {name: 'Reveal shimmer', src: a.revealShimmer, at: T.logoLock, volume: 0.45},
  ];
};

/** Music bed + SFX (+ optional Hindi narration) for the 15 s story. */
export const StoryAudio: React.FC = () => {
  const {durationInFrames} = useVideoConfig();
  const a = story.audio;
  const n = a.narration;
  const musicVolume = (f: number) =>
    a.volumes.music * interpolate(f, [0, 10, durationInFrames - 10, durationInFrames - 1], [0, 1, 1, 0], clamp);

  return (
    <>
      <Html5Audio src={staticFile(a.music)} volume={musicVolume} />
      {storyCues().map((c) => (
        <Sequence key={c.name} name={`SFX ${c.name}`} from={Math.max(0, Math.round(c.at))} durationInFrames={c.frames} layout="none">
          <Html5Audio src={staticFile(c.src)} volume={c.volume * a.volumes.sfx} />
        </Sequence>
      ))}
      {n.enabled ? (
        <Sequence name="Hindi narration" from={Math.round(n.startSec * 30)} layout="none">
          <Html5Audio src={staticFile(brand.audio.narration.src)} volume={n.volume} />
        </Sequence>
      ) : null}
    </>
  );
};
