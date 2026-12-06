import React from 'react';
import {AbsoluteFill, Html5Audio, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame} from 'remotion';
import {brand} from '../brand/brand.config';
import {bodyFont} from '../brand/fonts';
import {BrandTypography} from '../components/BrandTypography';
import {CharacterLogoReveal} from '../components/CharacterLogoReveal';
import {EndCard} from '../components/EndCard';
import {HighwayBackground} from '../components/HighwayBackground';
import {SafeZoneOverlay} from '../components/SafeZoneOverlay';
import {TaglineAnimation} from '../components/TaglineAnimation';
import {clamp, cue} from '../lib/timeline';
import timeline from './timeline.json';

export type Reel01Props = {
  /** Burn in English subtitles (false = subtitle-free master). */
  subtitles: boolean;
  withAudio: boolean;
  showSafeZones: boolean;
};

const FPS = timeline.fps;
const f = (s: number) => Math.round(s * FPS);
export const REEL_FRAMES = timeline.durationInFrames;
export const DISCLOSURE_END = 'Concept Film — Service Under Development';

/** Gentle filmic vignette shared by every live-action shot (no zooms, no flashy effects). */
const Vignette: React.FC = () => (
  <AbsoluteFill
    style={{background: 'radial-gradient(ellipse 85% 70% at 50% 45%, rgba(0,0,0,0) 55%, rgba(4,8,20,0.42) 100%)'}}
  />
);

const Shot: React.FC<{src: string; srcIn: number}> = ({src, srcIn}) => (
  <AbsoluteFill style={{backgroundColor: '#05080f'}}>
    <OffthreadVideo src={staticFile(src)} startFrom={f(srcIn)} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
    <Vignette />
  </AbsoluteFill>
);

/** The 8 s brand reveal from Shot 11, retimed: narration first, then COMING SOON and the disclosure. */
const BrandReveal: React.FC = () => {
  const frame = useCurrentFrame();
  const b = timeline.brand;
  const drift = interpolate(frame, [0, f(b.dur + b.skip)], [1.0, 1.05]);
  const dim = interpolate(frame, [cue.morphStart, cue.nameStart + 10], [0, 1], clamp);
  const fadeIn = interpolate(frame, [f(b.skip), f(b.skip + b.overlap)], [0, 1], clamp);
  return (
    <AbsoluteFill style={{opacity: fadeIn, backgroundColor: brand.colors.navy}}>
      <AbsoluteFill style={{transform: `scale(${drift})`}}>
        <HighwayBackground dim={dim} />
      </AbsoluteFill>
      <CharacterLogoReveal />
      <BrandTypography />
      <TaglineAnimation />
      <EndCard
        disclosure={DISCLOSURE_END}
        comingSoonStart={f(b.endCard.comingSoon)}
        disclosureStart={f(b.endCard.disclosure)}
        disclosureSize={36}
        disclosureColor="#C9D3E0"
      />
    </AbsoluteFill>
  );
};

/** Small, always-readable disclosure pill for the planned-service sequence. */
const ConceptLabel: React.FC<{dur: number}> = ({dur}) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 12, dur - 12, dur], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{alignItems: 'center', fontFamily: bodyFont}}>
      <div
        style={{
          marginTop: 268,
          opacity: o,
          padding: '10px 26px',
          borderRadius: 999,
          background: 'rgba(8,14,28,0.58)',
          border: '1px solid rgba(255,153,0,0.55)',
          color: '#F4F6FA',
          fontSize: 30,
          fontWeight: 500,
          letterSpacing: '0.06em',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <span style={{width: 10, height: 10, borderRadius: 5, background: brand.colors.logoOrange}} />
        {timeline.conceptLabel.text}
      </div>
    </AbsoluteFill>
  );
};

/** Premium cinematic subtitle: white Inter semi-bold, soft shadow, centred, inside the Reels safe area. */
const Subtitle: React.FC<{text: string; dur: number}> = ({text, dur}) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 3, dur - 3, dur], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 450, fontFamily: bodyFont}}>
      <div
        style={{
          opacity: o,
          maxWidth: 900,
          textAlign: 'center',
          color: '#FFFFFF',
          fontSize: 48,
          lineHeight: 1.25,
          fontWeight: 600,
          textShadow: '0 2px 3px rgba(0,0,0,0.85), 0 0 18px rgba(0,0,0,0.55)',
          WebkitTextStroke: '0.6px rgba(0,0,0,0.35)',
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

export const Reel01: React.FC<Reel01Props> = ({subtitles, withAudio, showSafeZones}) => {
  const b = timeline.brand;
  const L = timeline.conceptLabel;
  return (
    <AbsoluteFill style={{backgroundColor: '#05080f'}}>
      {timeline.shots.map((s) => (
        <Sequence key={s.id} name={`Shot ${s.beat} ${s.title}`} from={f(s.start)} durationInFrames={f(s.dur)}>
          <Shot src={s.src} srcIn={s.srcIn} />
        </Sequence>
      ))}
      <Sequence name="Shot 11 Brand reveal" from={f(b.start - b.skip)} durationInFrames={f(b.dur + b.skip)}>
        <BrandReveal />
      </Sequence>
      <Sequence name="Concept Visualisation label" from={f(L.start)} durationInFrames={f(L.end - L.start)}>
        <ConceptLabel dur={f(L.end - L.start)} />
      </Sequence>
      {subtitles
        ? timeline.subtitles.map((c, i) => (
            <Sequence key={i} name={`Sub: ${c.text}`} from={f(c.start)} durationInFrames={Math.max(1, f(c.end) - f(c.start))}>
              <Subtitle text={c.text} dur={Math.max(1, f(c.end) - f(c.start))} />
            </Sequence>
          ))
        : null}
      {withAudio ? <Html5Audio src={staticFile('reel/audio/mix/SaarthiMitra_Reel_01_Final_Audio.wav')} /> : null}
      {showSafeZones ? <SafeZoneOverlay /> : null}
    </AbsoluteFill>
  );
};
