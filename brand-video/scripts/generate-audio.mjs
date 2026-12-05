// Generates every sound used in Shot 11 from scratch (pure math, no samples),
// so there is no third-party licence to worry about: the output is original
// work owned by the project.
//
//   node scripts/generate-audio.mjs
//
// Output: public/audio/sfx/*.wav, public/audio/music/emotional-finish.wav and
// (only if missing) a silent placeholder public/audio/narration/narration_hi.wav.
// Everything is deterministic: the same files are produced on every run.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio');
const SR = 48000;

// ---------- helpers ----------
function writeWav(file, channels) {
  const n = channels[0].length;
  const ch = channels.length;
  const buf = Buffer.alloc(44 + n * ch * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * ch * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * ch * 2, 28);
  buf.writeUInt16LE(ch * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * ch * 2, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      buf.writeInt16LE(Math.round(v * 32767), o);
      o += 2;
    }
  }
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, buf);
  console.log('wrote', path.relative(process.cwd(), file));
}

// Deterministic PRNG (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const zeros = (sec) => new Float32Array(Math.round(sec * SR));

// State-variable filter (Chamberlin), returns band-pass and low-pass per sample.
function svf() {
  let low = 0;
  let band = 0;
  return (x, freq, q) => {
    const f = 2 * Math.sin((Math.PI * Math.min(freq, SR / 6)) / SR);
    low += f * band;
    const high = x - low - q * band;
    band += f * high;
    return {low, band, high};
  };
}

function normalize(chs, peak) {
  let m = 0;
  for (const c of chs) for (const v of c) m = Math.max(m, Math.abs(v));
  const g = m > 0 ? peak / m : 1;
  for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g;
  return chs;
}

// Simple stereo reverb (Schroeder/Freeverb-style combs + allpasses).
function reverb(L, R, {mix = 0.3, size = 0.84, damp = 0.3} = {}) {
  const combsL = [1116, 1188, 1277, 1356, 1422, 1491];
  const combsR = combsL.map((d) => d + 23);
  const aps = [556, 441, 341];
  const scale = SR / 44100;
  const run = (input, combs) => {
    const out = new Float32Array(input.length);
    for (const d0 of combs) {
      const d = Math.round(d0 * scale);
      const buf = new Float32Array(d);
      let idx = 0;
      let store = 0;
      for (let i = 0; i < input.length; i++) {
        const y = buf[idx];
        store = y * (1 - damp) + store * damp;
        buf[idx] = input[i] * 0.015 + store * size;
        idx = (idx + 1) % d;
        out[i] += y;
      }
    }
    for (const d0 of aps) {
      const d = Math.round(d0 * scale);
      const buf = new Float32Array(d);
      let idx = 0;
      for (let i = 0; i < out.length; i++) {
        const b = buf[idx];
        const y = -out[i] + b;
        buf[idx] = out[i] + b * 0.5;
        idx = (idx + 1) % d;
        out[i] = y;
      }
    }
    return out;
  };
  const wl = run(L, combsL);
  const wr = run(R, combsR);
  return [
    L.map((v, i) => v * (1 - mix) + wl[i] * mix * 3),
    R.map((v, i) => v * (1 - mix) + wr[i] * mix * 3),
  ];
}

// ---------- whoosh ----------
// Filtered noise with a rising-then-falling band centre and a stereo pan sweep.
function whoosh({dur, peakAt, fLow, fPeak, fEnd, seed, panFrom = -0.6, panTo = 0.6, q = 0.9, peak = 0.8}) {
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(seed);
  const f1 = svf();
  const f2 = svf();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const up = Math.min(t / peakAt, 1);
    const down = t > peakAt ? (t - peakAt) / (dur - peakAt) : 0;
    const freq = t <= peakAt ? fLow * Math.pow(fPeak / fLow, up * up) : fPeak * Math.pow(fEnd / fPeak, Math.sqrt(down));
    const env = t <= peakAt ? Math.pow(up, 2.2) : Math.pow(1 - down, 2.4);
    const noise = r() * 2 - 1;
    const b = f2(f1(noise, freq, q).band, freq * 1.5, q).band;
    const pan = panFrom + (panTo - panFrom) * (t / dur);
    const v = b * env;
    L[i] = v * Math.cos(((pan + 1) * Math.PI) / 4);
    R[i] = v * Math.sin(((pan + 1) * Math.PI) / 4);
  }
  const [rl, rr] = reverb(L, R, {mix: 0.25, size: 0.8});
  return normalize([rl, rr], peak);
}

// ---------- bass impact ----------
// Pitch-dropping sine "boom" + soft low thump, restrained, with a short room tail.
function impact() {
  const dur = 2.6;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(7);
  const lp = svf();
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 42 + 58 * Math.exp(-t * 9);
    phase += (2 * Math.PI * f) / SR;
    const attack = Math.min(t / 0.004, 1);
    const body = Math.sin(phase) * Math.exp(-t * 2.1) * attack;
    const sub = Math.sin(phase * 0.5) * Math.exp(-t * 1.4) * 0.35 * attack;
    const thump = lp(r() * 2 - 1, 180, 0.7).low * Math.exp(-t * 28) * 2.5;
    const v = Math.tanh((body + sub + thump) * 1.3);
    L[i] = v;
    R[i] = v;
  }
  const [rl, rr] = reverb(L, R, {mix: 0.18, size: 0.86, damp: 0.5});
  return normalize([rl, rr], 0.9);
}

// ---------- shimmer (light sweep) ----------
function shimmer() {
  const dur = 1.8;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(11);
  const f = svf();
  const partials = [1760, 2637, 3520, 4186];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.min(t / 0.25, 1) * Math.exp(-Math.max(t - 0.25, 0) * 2.6);
    const sweepF = 3000 + 5000 * Math.min(t / 0.9, 1);
    const air = f(r() * 2 - 1, sweepF, 1.2).band * 0.5;
    let bell = 0;
    partials.forEach((p, k) => {
      bell += Math.sin(2 * Math.PI * p * t + k) * Math.exp(-t * (2 + k)) * 0.12;
    });
    const pan = -0.7 + 1.4 * Math.min(t / 0.9, 1);
    const v = (air + bell) * env;
    L[i] = v * Math.cos(((pan + 1) * Math.PI) / 4);
    R[i] = v * Math.sin(((pan + 1) * Math.PI) / 4);
  }
  const [rl, rr] = reverb(L, R, {mix: 0.4, size: 0.88});
  return normalize([rl, rr], 0.6);
}

// ---------- music: emotional instrumental finish (8 s) ----------
// Warm string-like pad (detuned saws through a soft low-pass), a low drone,
// and a gentle piano-like motif that resolves on the final chord.
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

function music() {
  const dur = 8.6;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);

  // D major, emotional progression: Bm(add9) -> G(maj7) -> D/F# -> Asus4 -> A -> D
  const chords = [
    {t: 0.0, notes: [47, 54, 59, 61, 62]}, // Bm add9
    {t: 2.0, notes: [43, 50, 54, 59, 62]}, // Gmaj7
    {t: 4.0, notes: [42, 50, 54, 57, 62]}, // D/F#
    {t: 5.6, notes: [45, 52, 57, 62, 64]}, // Asus4
    {t: 6.4, notes: [45, 52, 57, 61, 64]}, // A
    {t: 7.0, notes: [38, 50, 54, 57, 62, 66]}, // D (resolution)
  ];
  const chordAt = (t) => {
    let c = chords[0];
    for (const ch of chords) if (t >= ch.t) c = ch;
    return c;
  };

  // Pad: render each chord segment with crossfades.
  const lpL = svf();
  const lpR = svf();
  const phases = new Map();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let sL = 0;
    let sR = 0;
    for (let ci = 0; ci < chords.length; ci++) {
      const c = chords[ci];
      const next = chords[ci + 1]?.t ?? dur;
      const fadeIn = Math.min(Math.max((t - c.t + 0.35) / 0.6, 0), 1);
      const fadeOut = Math.min(Math.max((next + 0.25 - t) / 0.6, 0), 1);
      const w = fadeIn * fadeOut;
      if (w <= 0) continue;
      c.notes.forEach((m, k) => {
        for (const det of [-0.11, 0.0, 0.12]) {
          const key = `${ci}-${k}-${det}`;
          const f = midi(m) * Math.pow(2, det / 12);
          const ph = (phases.get(key) ?? (k * 0.37 + det)) + f / SR;
          phases.set(key, ph);
          const saw = 2 * (ph - Math.floor(ph + 0.5));
          const amp = (m < 48 ? 0.5 : 0.28) * w;
          if (det < 0) sL += saw * amp;
          else if (det > 0) sR += saw * amp;
          else {
            sL += saw * amp * 0.6;
            sR += saw * amp * 0.6;
          }
        }
      });
    }
    // Swell: quiet start, opens up toward the resolution.
    const swell = 0.35 + 0.65 * Math.min(t / 7, 1);
    const cutoff = 500 + 1600 * Math.min(t / 7.2, 1);
    L[i] = lpL(sL, cutoff, 0.8).low * swell;
    R[i] = lpR(sR, cutoff, 0.8).low * swell;
  }

  // Low cinematic drone (D) to glue it together.
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const d = Math.sin(2 * Math.PI * midi(26) * t) * 0.35 * Math.min(t / 1.5, 1);
    L[i] += d;
    R[i] += d;
  }

  // Piano-like motif (additive partials, exponential decay), enters with the name.
  const motif = [
    {t: 4.05, m: 66}, {t: 4.55, m: 69}, {t: 5.05, m: 71}, {t: 5.6, m: 69},
    {t: 6.05, m: 73}, {t: 6.4, m: 76}, {t: 7.0, m: 74}, {t: 7.0, m: 66}, {t: 7.02, m: 69},
  ];
  for (const note of motif) {
    const f0 = midi(note.m);
    const start = Math.round(note.t * SR);
    const len = Math.round(2.2 * SR);
    const pan = (note.m - 70) / 14;
    for (let j = 0; j < len && start + j < n; j++) {
      const t = j / SR;
      let v = 0;
      [1, 2, 3, 4].forEach((h, k) => {
        v += Math.sin(2 * Math.PI * f0 * h * t) * [1, 0.42, 0.18, 0.08][k] * Math.exp(-t * (1.6 + k * 1.3));
      });
      v *= Math.min(t / 0.004, 1) * 0.55;
      L[start + j] += v * (1 - pan) * 0.8;
      R[start + j] += v * (1 + pan) * 0.8;
    }
  }

  const [rl, rr] = reverb(L, R, {mix: 0.35, size: 0.87, damp: 0.35});
  // Gentle fade at the very end.
  const fadeStart = Math.round(7.7 * SR);
  for (let i = fadeStart; i < n; i++) {
    const g = 1 - (i - fadeStart) / (n - fadeStart);
    rl[i] *= g;
    rr[i] *= g;
  }
  return normalize([rl, rr], 0.8);
}

// ---------- narration placeholder ----------
function narrationPlaceholder() {
  return [zeros(5)];
}

// ---------- write ----------
writeWav(path.join(ROOT, 'sfx', 'whoosh-in.wav'), whoosh({dur: 1.7, peakAt: 0.9, fLow: 250, fPeak: 2200, fEnd: 500, seed: 1, peak: 0.7}));
writeWav(
  path.join(ROOT, 'sfx', 'whoosh-converge.wav'),
  whoosh({dur: 1.2, peakAt: 0.74, fLow: 300, fPeak: 3600, fEnd: 900, seed: 2, panFrom: 0.5, panTo: -0.1, q: 0.7, peak: 0.85}),
);
writeWav(
  path.join(ROOT, 'sfx', 'whoosh-soft.wav'),
  whoosh({dur: 1.1, peakAt: 0.45, fLow: 400, fPeak: 1500, fEnd: 400, seed: 3, panFrom: -0.3, panTo: 0.3, q: 1.2, peak: 0.5}),
);
writeWav(path.join(ROOT, 'sfx', 'bass-impact.wav'), impact());
writeWav(path.join(ROOT, 'sfx', 'light-sweep-shimmer.wav'), shimmer());
writeWav(path.join(ROOT, 'music', 'emotional-finish.wav'), music());

const narr = path.join(ROOT, 'narration', 'narration_hi.wav');
if (!fs.existsSync(narr)) {
  writeWav(narr, narrationPlaceholder());
} else {
  console.log('kept existing', path.relative(process.cwd(), narr), '(not overwritten)');
}
