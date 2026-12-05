import React from 'react';
import {Html5Audio, Sequence, interpolate, staticFile, useVideoConfig} from 'remotion';
import {brand} from '../brand/brand.config';
import {clamp, cue, sec} from '../lib/timeline';

export type SfxCue = {src: string; at: number; volume?: number};

/** Default SFX cues, aligned to the storyboard in brand.timing. */
export const defaultSfxCues = (): SfxCue[] => [
  {src: brand.audio.whooshIn, at: cue.trailsStart, volume: 0.7},
  {src: brand.audio.whooshConverge, at: cue.convergeAt - sec(0.75), volume: 0.85},
  {src: brand.audio.impact, at: cue.convergeAt - 1, volume: 0.8},
  {src: brand.audio.shimmer, at: cue.sweepStart, volume: 0.55},
  {src: brand.audio.whooshSoft, at: cue.taglineStart - 6, volume: 0.45},
];

type Props = {
  sfx?: SfxCue[];
  withMusic?: boolean;
  withNarration?: boolean;
};

/**
 * Central audio mixer: music bed, timed SFX and the Hindi narration.
 * When a real narration is supplied (isPlaceholder = false) the music ducks
 * underneath the voice automatically.
 */
export const AudioMix: React.FC<Props> = ({sfx = defaultSfxCues(), withMusic = true, withNarration = true}) => {
  const {durationInFrames} = useVideoConfig();
  const a = brand.audio;
  const n = a.narration;
  const nStart = sec(n.startSec);
  const duck = withNarration && !n.isPlaceholder;
  const v = a.volumes;

  const musicVolume = (f: number) => {
    const fadeIn = interpolate(f, [0, 12], [0, 1], clamp);
    const fadeOut = interpolate(f, [durationInFrames - 8, durationInFrames - 1], [1, 0], clamp);
    const ducked = duck
      ? interpolate(f, [nStart - 8, nStart, durationInFrames - 20, durationInFrames - 6], [v.music, v.musicUnderNarration, v.musicUnderNarration, v.music], clamp)
      : v.music;
    return ducked * fadeIn * fadeOut;
  };

  return (
    <>
      {withMusic ? <Html5Audio src={staticFile(a.music)} volume={musicVolume} /> : null}
      {sfx.map((s, i) => (
        <Sequence key={`${s.src}-${i}`} from={Math.max(0, s.at)} layout="none" name={`SFX ${s.src.split('/').pop()}`}>
          <Html5Audio src={staticFile(s.src)} volume={(s.volume ?? 1) * v.sfx} />
        </Sequence>
      ))}
      {withNarration ? (
        <Sequence from={nStart} layout="none" name="Hindi narration">
          <Html5Audio src={staticFile(n.src)} volume={n.volume} />
        </Sequence>
      ) : null}
    </>
  );
};
