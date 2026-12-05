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

// =====================================================================
// Story (15 s "From Breakdown to Brotherhood") sound design
// =====================================================================

// Diesel engine: each cylinder firing is a short low thump of filtered noise
// plus a low sine; `rate(t)` is firings per second, `amp(t)` the level and
// `miss(i)` drops individual firings (sputter).
function engine({dur, rate, amp, miss = () => false, seed}) {
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(seed);
  const lp = svf();
  let t = 0;
  let k = 0;
  const events = [];
  while (t < dur) {
    const a = amp(t);
    if (a > 0.001 && !miss(k)) events.push({t, a, j: r()});
    t += 1 / Math.max(rate(t), 1);
    k++;
  }
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = lp(r() * 2 - 1, 260, 0.6).low * 3;
  for (const e of events) {
    const s0 = Math.round(e.t * SR);
    const len = Math.round(0.07 * SR);
    for (let j = 0; j < len && s0 + j < n; j++) {
      const tt = j / SR;
      const env = Math.exp(-tt * 55) * Math.min(tt / 0.002, 1);
      const v = (Math.sin(2 * Math.PI * (55 + e.j * 10) * tt) * 0.8 + noise[s0 + j] * 0.6) * env * e.a;
      L[s0 + j] += v;
      R[s0 + j] += v * 0.92;
    }
  }
  // A little steady low rumble under the firings.
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    const rum = Math.sin(2 * Math.PI * 38 * tt) * 0.12 * amp(tt);
    L[i] += rum;
    R[i] += rum;
  }
  return [L, R];
}

function thud(dur = 0.5, f = 70, seed = 21, decay = 14) {
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const r = rng(seed);
  const lp = svf();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    L[i] = (Math.sin(2 * Math.PI * f * t) * 0.8 + lp(r() * 2 - 1, 400, 0.7).low * 2) * Math.exp(-t * decay) * Math.min(t / 0.003, 1);
  }
  return [L, L.slice()];
}

function engineStall() {
  const dur = 2.2;
  const out = engine({
    dur,
    seed: 31,
    rate: (t) => (t < 1.15 ? 26 : 26 - (t - 1.15) * 26),
    amp: (t) => (t < 0.15 ? t / 0.15 : t < 1.15 ? 1 : t < 1.8 ? 1 - ((t - 1.15) / 0.65) * 0.7 : 0),
    miss: (i) => i > 30 && (i % 3 === 1 || i % 7 === 0),
  });
  // final clunk as the engine dies
  const [c] = thud(0.6, 55, 33, 9);
  const at = Math.round(1.78 * SR);
  for (let i = 0; i < c.length && at + i < out[0].length; i++) {
    out[0][at + i] += c[i] * 0.8;
    out[1][at + i] += c[i] * 0.8;
  }
  return normalize(out, 0.85);
}

function engineStart() {
  const dur = 2.4;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  // starter motor: two short whirring cranks
  for (const [s0, len] of [[0.0, 0.22], [0.27, 0.22]]) {
    for (let j = 0; j < len * SR; j++) {
      const t = j / SR;
      const ph = 2 * Math.PI * 170 * t;
      const saw = 2 * ((ph / (2 * Math.PI)) % 1) - 1;
      const v = saw * (0.5 + 0.5 * Math.sin(2 * Math.PI * 9 * t)) * 0.25 * Math.min(t / 0.02, 1) * Math.min((len - t) / 0.03, 1);
      L[Math.round(s0 * SR) + j] += v;
      R[Math.round(s0 * SR) + j] += v;
    }
  }
  const [eL, eR] = engine({
    dur,
    seed: 41,
    rate: (t) => (t < 0.55 ? 10 : Math.min(22, 10 + (t - 0.55) * 30)),
    amp: (t) => (t < 0.5 ? 0 : t < 0.7 ? 1 : t < 1.6 ? 0.75 : Math.max(0, 0.75 * (1 - (t - 1.6) / 0.8))),
  });
  for (let i = 0; i < n; i++) {
    L[i] += eL[i];
    R[i] += eR[i];
  }
  return normalize([L, R], 0.7);
}

function hazardTicks() {
  const dur = 6.5;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const step = 1 / 3; // the lights toggle every 10 frames
  for (let k = 0; k * step < dur - 0.05; k++) {
    const s0 = Math.round(k * step * SR);
    const f = k % 2 === 0 ? 2400 : 1900;
    for (let j = 0; j < 0.02 * SR && s0 + j < n; j++) {
      const t = j / SR;
      L[s0 + j] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 400) * 0.6;
    }
  }
  return normalize([L, L.slice()], 0.35);
}

function chime(notes, dur = 1.4, peak = 0.6) {
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  notes.forEach(({t0, m}, idx) => {
    const f0 = midi(m);
    for (let j = 0; t0 * SR + j < n; j++) {
      const t = j / SR;
      const v = (Math.sin(2 * Math.PI * f0 * t) + 0.25 * Math.sin(2 * Math.PI * f0 * 2 * t) * Math.exp(-t * 6)) * Math.exp(-t * 4) * Math.min(t / 0.003, 1);
      const i = Math.round(t0 * SR) + j;
      L[i] += v * (idx % 2 ? 0.8 : 1);
      R[i] += v * (idx % 2 ? 1 : 0.8);
    }
  });
  const [rl, rr] = reverb(L, R, {mix: 0.3, size: 0.8});
  return normalize([rl, rr], peak);
}

function tapSend() {
  const a = chime([{t0: 0, m: 88}], 0.35, 0.5);
  const w = whoosh({dur: 0.8, peakAt: 0.35, fLow: 800, fPeak: 4000, fEnd: 1500, seed: 51, q: 1.4, peak: 0.35});
  const n = Math.round(1.0 * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = (a[0][i] ?? 0) + (w[0][i - Math.round(0.12 * SR)] ?? 0);
    R[i] = (a[1][i] ?? 0) + (w[1][i - Math.round(0.12 * SR)] ?? 0);
  }
  return normalize([L, R], 0.5);
}

// Three spanner strokes: metallic clank (inharmonic partials) + ratchet clicks.
function repair() {
  const dur = 1.3;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(61);
  const partials = [523, 1287, 2133, 3470];
  for (const at of [0.08, 0.4, 0.71]) {
    const s0 = Math.round(at * SR);
    for (let j = 0; j < 0.5 * SR && s0 + j < n; j++) {
      const t = j / SR;
      let v = 0;
      partials.forEach((p, k) => (v += Math.sin(2 * Math.PI * p * (1 + r() * 0.0005) * t) * Math.exp(-t * (9 + k * 7)) / (k + 1)));
      v += (r() * 2 - 1) * Math.exp(-t * 120) * 0.6;
      L[s0 + j] += v * 0.7;
      R[s0 + j] += v * 0.55;
    }
    // ratchet clicks after each stroke
    for (let c = 0; c < 4; c++) {
      const cs = s0 + Math.round((0.1 + c * 0.035) * SR);
      for (let j = 0; j < 0.006 * SR && cs + j < n; j++) {
        const v = (r() * 2 - 1) * Math.exp(-(j / SR) * 900) * 0.5;
        L[cs + j] += v;
        R[cs + j] += v;
      }
    }
  }
  const [rl, rr] = reverb(L, R, {mix: 0.15, size: 0.7, damp: 0.5});
  return normalize([rl, rr], 0.6);
}

// Story score: tense and sparse, warming as help arrives, uplifting at the
// handshake, resolving on the logo and holding.
function storyMusic() {
  const dur = 15.4;
  const n = Math.round(dur * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const chords = [
    {t: 0.0, notes: [47, 54, 59, 61, 62]}, // Bm add9 (the road)
    {t: 1.8, notes: [43, 50, 55, 59, 62]}, // G (breakdown, unresolved)
    {t: 3.6, notes: [40, 47, 55, 59, 62]}, // Em7 (asking for help)
    {t: 5.2, notes: [43, 50, 54, 59, 62]}, // Gmaj7 (help is coming)
    {t: 7.1, notes: [42, 50, 54, 57, 62]}, // D/F# (repair)
    {t: 8.2, notes: [45, 52, 57, 61, 64]}, // A (lights on)
    {t: 9.8, notes: [43, 50, 55, 59, 66]}, // G add (handshake)
    {t: 10.8, notes: [45, 52, 57, 61, 64, 69]}, // A (build)
    {t: 11.65, notes: [38, 50, 54, 57, 62, 66, 69]}, // D (logo)
  ];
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
      const w = Math.min(Math.max((t - c.t + 0.3) / 0.6, 0), 1) * Math.min(Math.max((next + 0.25 - t) / 0.6, 0), 1);
      if (w <= 0) continue;
      c.notes.forEach((m, k) => {
        for (const det of [-0.1, 0, 0.11]) {
          const key = `${ci}-${k}-${det}`;
          const ph = (phases.get(key) ?? k * 0.31 + det) + (midi(m) * Math.pow(2, det / 12)) / SR;
          phases.set(key, ph);
          const saw = 2 * (ph - Math.floor(ph + 0.5));
          const a = (m < 48 ? 0.5 : 0.26) * w;
          if (det < 0) sL += saw * a;
          else if (det > 0) sR += saw * a;
          else {
            sL += saw * a * 0.6;
            sR += saw * a * 0.6;
          }
        }
      });
    }
    // Dynamics: quiet and dark, a dip at the breakdown, warming, open at the logo.
    const level = t < 1.8 ? 0.45 : t < 3.6 ? 0.38 : t < 8.2 ? 0.38 + (t - 3.6) * 0.06 : t < 11.65 ? 0.66 + (t - 8.2) * 0.07 : 0.95;
    const cutoff = t < 3.6 ? 600 : t < 8.2 ? 600 + (t - 3.6) * 160 : t < 11.65 ? 1340 + (t - 8.2) * 180 : 2200;
    L[i] = lpL(sL, cutoff, 0.8).low * level;
    R[i] = lpR(sR, cutoff, 0.8).low * level;
  }
  // soft pulse from the moment help is on the way
  for (let b = 0; b * 0.333 < dur; b++) {
    const t0 = b * 0.333;
    if (t0 < 4.45 || t0 > 11.6) continue;
    const f0 = midi(b % 2 ? 50 : 45);
    const s0 = Math.round(t0 * SR);
    for (let j = 0; j < 0.25 * SR && s0 + j < n; j++) {
      const t = j / SR;
      const v = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t * 14) * 0.22 * Math.min((t0 - 4.45) / 1.5, 1);
      L[s0 + j] += v;
      R[s0 + j] += v;
    }
  }
  // piano motif: hopeful from the lights-on, rising into the logo
  const motif = [
    {t: 8.25, m: 69}, {t: 8.7, m: 73}, {t: 9.15, m: 76},
    {t: 9.8, m: 74}, {t: 10.15, m: 78}, {t: 10.5, m: 81}, {t: 10.85, m: 76}, {t: 11.2, m: 78},
    {t: 11.65, m: 74}, {t: 11.66, m: 78}, {t: 11.67, m: 81}, {t: 12.4, m: 86}, {t: 13.2, m: 81},
  ];
  for (const note of motif) {
    const f0 = midi(note.m);
    const start = Math.round(note.t * SR);
    const pan = (note.m - 78) / 14;
    for (let j = 0; j < 2.6 * SR && start + j < n; j++) {
      const t = j / SR;
      let v = 0;
      [1, 2, 3, 4].forEach((h, k) => (v += Math.sin(2 * Math.PI * f0 * h * t) * [1, 0.42, 0.18, 0.08][k] * Math.exp(-t * (1.4 + k * 1.2))));
      v *= Math.min(t / 0.004, 1) * 0.5;
      L[start + j] += v * (1 - pan) * 0.8;
      R[start + j] += v * (1 + pan) * 0.8;
    }
  }
  // drone
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const d = Math.sin(2 * Math.PI * midi(t < 11.65 ? 35 : 26) * t) * 0.28 * Math.min(t / 1.5, 1);
    L[i] += d;
    R[i] += d;
  }
  const [rl, rr] = reverb(L, R, {mix: 0.35, size: 0.87, damp: 0.35});
  const fadeStart = Math.round(14.2 * SR);
  const fadeEnd = Math.round(15.0 * SR);
  for (let i = fadeStart; i < n; i++) {
    const g = Math.max(0, 1 - (i - fadeStart) / (fadeEnd - fadeStart));
    rl[i] *= g;
    rr[i] *= g;
  }
  return normalize([rl, rr], 0.8);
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

writeWav(path.join(ROOT, 'sfx', 'story', 'engine-drive-stall.wav'), engineStall());
writeWav(path.join(ROOT, 'sfx', 'story', 'engine-start.wav'), engineStart());
writeWav(path.join(ROOT, 'sfx', 'story', 'hazard-ticks.wav'), hazardTicks());
writeWav(path.join(ROOT, 'sfx', 'story', 'door.wav'), normalize(thud(0.5, 90, 23, 18), 0.5));
writeWav(path.join(ROOT, 'sfx', 'story', 'phone-send.wav'), tapSend());
writeWav(path.join(ROOT, 'sfx', 'story', 'notification.wav'), chime([{t0: 0, m: 84}, {t0: 0.14, m: 91}], 1.4, 0.55));
writeWav(path.join(ROOT, 'sfx', 'story', 'repair.wav'), repair());
writeWav(path.join(ROOT, 'music', 'story-music.wav'), storyMusic());

const narr = path.join(ROOT, 'narration', 'narration_hi.wav');
if (!fs.existsSync(narr)) {
  writeWav(narr, narrationPlaceholder());
} else {
  console.log('kept existing', path.relative(process.cwd(), narr), '(not overwritten)');
}
