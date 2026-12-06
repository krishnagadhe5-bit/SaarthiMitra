"""Reel 01 sound: original score, sound design, dialogue/narration processing and final mix.

Everything here is generated in code or taken from the approved clips' own audio,
so there are no third-party music or SFX licences involved.
Reads src/reel/timeline.json, writes stems to public/reel/audio/stems/ and the
final -14 LUFS mix to public/reel/audio/mix/SaarthiMitra_Reel_01_Final_Audio.wav.
Run:  python scripts/reel/mix_audio.py
"""
import json, os, subprocess, tempfile
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, "public")
SR = 48000
T = json.load(open(os.path.join(ROOT, "src", "reel", "timeline.json"), encoding="utf-8"))
DUR = T["duration"]; N = int(DUR * SR) + SR
rng = np.random.default_rng(11)

def z(): return np.zeros((N, 2))
def idx(t): return max(0, int(round(t * SR)))
def db(x): return 10 ** (x / 20)
def lp(x, fc, o=2): return sosfilt(butter(o, fc, "low", fs=SR, output="sos"), x, axis=0)
def hp(x, fc, o=2): return sosfilt(butter(o, fc, "high", fs=SR, output="sos"), x, axis=0)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), x, axis=0)
def st(m, pan=0.0):
    m = np.asarray(m); l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    return np.stack([m * l * 1.414, m * r * 1.414], 1)
def put(track, sig, t, gain=1.0):
    i = idx(t)
    if i >= N: return
    s = sig[: N - i]; track[i : i + len(s)] += s * gain
def fade(sig, fi=0.01, fo=0.05):
    n = len(sig); a = np.ones(n)
    k = min(n, int(fi * SR)); a[:k] = np.linspace(0, 1, k)
    k = min(n, int(fo * SR)); a[n - k :] = np.minimum(a[n - k :], np.linspace(1, 0, k))
    return sig * (a[:, None] if sig.ndim == 2 else a)
def load(path, a=None, b=None):
    x, sr = sf.read(path, always_2d=True)
    if sr != SR: raise SystemExit(f"{path}: expected {SR} Hz")
    if x.shape[1] == 1: x = np.repeat(x, 2, 1)
    return x[idx(a) if a else 0 : idx(b) if b else None]
def ff(path_in, chain):
    """Run an ffmpeg audio filter chain on a file, return the processed array."""
    out = tempfile.mktemp(suffix=".wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path_in, "-af", chain, "-ar", str(SR), "-ac", "2", out], check=True)
    x, _ = sf.read(out, always_2d=True); os.remove(out); return x

def reverb(x, secs=2.6, mix=0.3, seed=3):
    r = np.random.default_rng(seed); n = int(secs * SR); t = np.arange(n) / SR
    ir = r.standard_normal((n, 2)) * np.exp(-t * 6.9 / secs)[:, None]
    ir = lp(ir, 6000); ir[: int(0.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
    wet = np.stack([fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in (0, 1)], 1)
    return x * (1 - mix) + wet * mix * 2.2

# ------------------------------------------------------------------ instruments
def nf(n): return 440 * 2 ** ((n - 69) / 12)
def env_adsr(n, a, r, sus=1.0):
    e = np.ones(n) * sus; ka = min(n, int(a * SR)); kr = min(n, int(r * SR))
    e[:ka] = np.linspace(0, sus, ka); e[n - kr :] *= np.linspace(1, 0, kr); return e
def saw(f, n, det=0.0, ph=0.0):
    t = np.arange(n) / SR; y = np.zeros(n); k = 1
    while k * f < 9000 and k <= 30:
        y += np.sin(2 * np.pi * k * f * (1 + det) * t + ph * k) / k; k += 1
    return y
def pad(notes, d, bright=1200, a=1.2, r=1.6, g=0.06):
    n = int(d * SR); out = np.zeros((n, 2))
    for i, m in enumerate(notes):
        f = nf(m)
        for det, pan in ((-0.004, -0.6), (0.0, 0.0), (0.0045, 0.6)):
            out += st(saw(f, n, det, rng.uniform(0, 6)), pan) * 0.33
    out = lp(out, bright, 2) * env_adsr(n, a, r)[:, None]
    return out * g / max(1, len(notes)) * 3
def strings(notes, d, a=1.0, r=1.4, g=0.05, bright=2600):
    n = int(d * SR); t = np.arange(n) / SR; out = np.zeros((n, 2))
    for m in notes:
        f = nf(m); vib = 1 + 0.0035 * np.sin(2 * np.pi * 5.2 * t + rng.uniform(0, 6))
        ph = 2 * np.pi * np.cumsum(f * vib) / SR; y = np.zeros(n)
        for k in range(1, 14): y += np.sin(k * ph) / k * (0.85 ** k)
        out += st(y, rng.uniform(-0.5, 0.5))
    out = lp(out, bright) * env_adsr(n, a, r)[:, None]
    return out * g / max(1, len(notes)) * 3
def piano(m, d=3.0, g=0.12, pan=0.0):
    n = int(d * SR); t = np.arange(n) / SR; f = nf(m); y = np.zeros(n)
    for k, amp in enumerate([1, 0.5, 0.28, 0.16, 0.09, 0.05], 1):
        fk = f * k * np.sqrt(1 + 0.0004 * k * k)
        y += amp * np.sin(2 * np.pi * fk * t) * np.exp(-t * (1.6 + k * 0.9))
    y += lp(rng.standard_normal(n), 3000) * np.exp(-t * 90) * 0.05
    y *= np.minimum(1, t / 0.004)
    return st(y * g, pan)
def celesta(m, d=1.6, g=0.05, pan=0.0):
    n = int(d * SR); t = np.arange(n) / SR; f = nf(m)
    y = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t * 8)) * np.exp(-t * 3.2)
    return st(y * np.minimum(1, t / 0.002) * g, pan)
def boom(d=3.5, f0=70, f1=38, g=0.5):
    n = int(d * SR); t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t * 4)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 1.5)
    y += lp(rng.standard_normal(n), 900) * np.exp(-t * 18) * 0.35
    return st(y * g)
def tom(g=0.25, f0=95):
    n = int(1.2 * SR); t = np.arange(n) / SR; f = f0 * (1 + 0.5 * np.exp(-t * 30))
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 5) + lp(rng.standard_normal(n), 1500) * np.exp(-t * 40) * 0.2
    return st(y * g)
def riser(d=2.5, g=0.08):
    n = int(d * SR); t = np.arange(n) / SR; x = rng.standard_normal((n, 2))
    lo = lp(x, 900); hi = lp(x, 5000); w = (t / d)[:, None]
    return (lo * (1 - w) + hi * w) * (w ** 2) * g

# ------------------------------------------------------------------ timing helpers
shot = {s["id"]: s for s in T["shots"]}
B = T["brand"]; BRAND0 = B["start"] - B["skip"]  # timeline time of reveal frame 0
def S(i): return shot[i]["start"]
def E(i): return shot[i]["start"] + shot[i]["dur"]
def src_t(i, t_src): return S(i) + t_src - shot[i]["srcIn"]

# ------------------------------------------------------------------ MUSIC (original score)
music = z()
D2, F2, G2, A2, Bb2, C3, D3, E3, F3, G3, A3, Bb3, C4, D4, E4, F4, G4, A4, Bb4, C5, D5, E5, F5, G5, A5 = (
    38, 41, 43, 45, 46, 48, 50, 52, 53, 55, 57, 58, 60, 62, 64, 65, 67, 69, 70, 72, 74, 76, 77, 79, 81)
CH = {  # voicings
    "Dm9": [D3, A3, E4, F4], "Dm": [D3, A3, D4, F4], "Bb": [Bb2, F3, D4, F4], "Gm": [G2, D3, Bb3, D4],
    "A": [A2, E3, C4 + 1, E4], "F": [F2, C3, A3, C4], "C": [C3, G3, C4, E4], "Fmaj": [F3, A3, C4, E4],
    "Csus": [C3, G3, C4, F4], "CE": [E3, G3, C4, G4],
}
BASS = {"Dm9": D2, "Dm": D2, "Bb": Bb2 - 12, "Gm": G2, "A": A2 - 12, "F": F2, "C": C3 - 12, "Fmaj": F2, "Csus": C3 - 12, "CE": E3 - 12}
def chords(seq, t0, t1, padg=0.05, strg=0.0, bright=1400, bass=0.0, arp=0.0, pno=0.0):
    step = (t1 - t0) / len(seq)
    for k, c in enumerate(seq):
        t = t0 + k * step; d = step + 1.2
        put(music, pad(CH[c], d, bright, a=min(1.2, step * 0.4), r=1.2, g=padg), t)
        if strg: put(music, strings([n + 12 for n in CH[c][1:]], d, a=step * 0.5, g=strg), t)
        if bass: put(music, strings([BASS[c]], d, a=0.4, g=bass, bright=500), t)
        if pno:
            notes = [CH[c][1] + 12, CH[c][2] + 12, CH[c][3] + 12, CH[c][2] + 12]
            for j, m in enumerate(notes): put(music, piano(m, 3, pno, pan=(j - 1.5) * 0.25), t + j * step / 4)
        if arp:
            notes = [CH[c][2] + 24, CH[c][3] + 24, CH[c][1] + 24, CH[c][3] + 24]
            nn = max(4, int(step / 0.3)); dt = step / nn
            for j in range(nn): put(music, celesta(notes[j % 4], g=arp, pan=0.4 if j % 2 else -0.4), t + j * dt)

# 01 calm & atmospheric
chords(["Dm9"], 0.0, E("01") + 0.6, padg=0.045, bright=900)
for j, m in enumerate([A4, F4, E4, D4]): put(music, piano(m, 3.5, 0.07, pan=0.2 - j * 0.1), 0.35 + j * 1.05)
# 02 breakdown: subtle tension
put(music, strings([D2 + 12], E("02") - S("02") + 1.5, a=0.6, g=0.05, bright=400), S("02") - 0.1)
for k in range(4): put(music, tom(0.09, 60), S("02") + 0.55 + k * 0.62)
# 03-05 emotional, uncertain
chords(["Dm", "Bb", "Gm", "A"], S("03"), S("05"), padg=0.05, strg=0.018, bright=1300, bass=0.03, pno=0.06)
chords(["Dm", "Bb"], S("05"), S("06"), padg=0.04, bright=900)
# 06-07 hope begins
put(music, riser(1.4, 0.03), S("06") - 1.2)
chords(["F", "C", "Dm", "Bb"], S("06"), S("08"), padg=0.05, strg=0.02, bright=1700, bass=0.03, arp=0.022)
# 08A arrival: gradual inspirational build
chords(["Gm", "Bb", "Csus"], S("08"), S("09"), padg=0.055, strg=0.03, bright=2200, bass=0.04, arp=0.025)
for k in range(int((E("08") - S("08")) / 0.83)): put(music, tom(0.07 + k * 0.012, 90), S("08") + k * 0.83)
# 08B dialogue (music sits low anyway, ducked further below)
chords(["F", "C"], S("09"), S("10"), padg=0.045, bright=1200, bass=0.02)
# 09 repair: warm, reassuring
chords(["F", "CE", "Dm", "Bb"], S("10"), S("11"), padg=0.05, strg=0.025, bright=1800, bass=0.035, pno=0.055)
# 10A dialogue
chords(["Gm", "C"], S("11"), S("12"), padg=0.04, bright=1100, bass=0.02)
# 10B emotional climax
put(music, riser(1.8, 0.04), S("12") - 1.6)
chords(["Bb", "C", "Dm", "F"], S("12"), B["start"] + 0.6, padg=0.07, strg=0.05, bright=3000, bass=0.06, arp=0.03, pno=0.06)
for k, tt in enumerate([0, 1.3, 2.6, 3.5, 3.9]): put(music, tom(0.16 + 0.03 * k, 70), S("12") + tt)
# 11 brand: confident finish, resolves on F at the logo lock
lock = BRAND0 + 5.65
chords(["Bb", "Csus"], B["start"] + 0.6, lock, padg=0.06, strg=0.04, bright=2200, bass=0.05, arp=0.02)
put(music, boom(4.5, 80, 40, 0.42), lock - 0.05)
put(music, pad(CH["Fmaj"] + [C5], DUR - lock + 0.2, 2400, a=0.05, r=3.2, g=0.075), lock)
put(music, strings([F4, A4, C5, F5], DUR - lock + 0.2, a=0.3, r=3.2, g=0.045), lock)
put(music, strings([F2], DUR - lock + 0.2, a=0.1, r=3.0, g=0.07, bright=400), lock)
for j, m in enumerate([F5, C5, A4, F4]): put(music, piano(m, 4, 0.06), lock + 0.4 + j * 0.45)
music = reverb(music, 3.0, 0.32)

# ------------------------------------------------------------------ voice tracks
VO_CHAIN = ("highpass=f=75,equalizer=f=220:t=q:w=1.2:g=-2,equalizer=f=3200:t=q:w=1.5:g=2,"
            "deesser=i=0.35,acompressor=threshold=-20dB:ratio=3:attack=8:release=140:makeup=2,"
            "loudnorm=I=-16:TP=-2:LRA=7")
DLG_CHAIN = ("highpass=f=90,afftdn=nr=8:nf=-40,equalizer=f=3000:t=q:w=1.5:g=1.5,deesser=i=0.3,"
             "acompressor=threshold=-22dB:ratio=2.5:attack=10:release=150:makeup=2")
narration = z(); driver = z(); mechanic = z(); speech_mask = np.zeros(N)
for n_ in T["narration"]:
    p = os.path.join(PUB, n_["file"])
    if os.path.exists(p):
        put(narration, fade(ff(p, VO_CHAIN), 0.005, 0.04), n_["start"], 1.0)
    speech_mask[idx(n_["start"]) : idx(n_["start"] + n_["dur"])] = 1  # duck even for placeholders

# Dialogue: whole clip audio is cleaned, then each speaker's lines are cut out
# into their own track (with short fades); the rest of the clip stays as ambience.
dialog_shots = {}
for d in T["dialogue"]:
    s = shot[d["shot"]]
    if d["shot"] not in dialog_shots:
        dialog_shots[d["shot"]] = ff(os.path.join(PUB, s["audio"]), DLG_CHAIN)
    clip = dialog_shots[d["shot"]]
    a = d["start"] - s["start"] + s["srcIn"] - 0.08; b = d["end"] - s["start"] + s["srcIn"] + 0.12
    seg = fade(clip[idx(a) : idx(b)], 0.04, 0.08)
    put(driver if d["speaker"] == "driver" else mechanic, seg, d["start"] - 0.08, db(1.5))
    speech_mask[idx(d["start"]) : idx(d["end"])] = 2

# ------------------------------------------------------------------ ambience / vehicles / repair / fx
amb = z(); veh = z(); rep = z(); fx = z(); brandfx = z()
# night highway bed: soft wind + distant traffic rumble + light insects, through the outdoor shots
n_amb = N
bed = lp(rng.standard_normal((n_amb, 2)), 500) * 0.012 + bp(rng.standard_normal((n_amb, 2)), 3800, 6500) * 0.0018
tt = np.arange(n_amb) / SR
bed[:, 0] *= 1 + 0.4 * np.sin(2 * np.pi * 0.07 * tt); bed[:, 1] *= 1 + 0.4 * np.sin(2 * np.pi * 0.05 * tt + 1)
outdoor = np.zeros(N)
for i in ("01", "02", "03", "04", "05", "08", "09", "10", "11", "12"):
    outdoor[idx(S(i)) : idx(E(i))] = 1
outdoor[idx(S("06")) : idx(E("07"))] = 0
k = int(0.35 * SR); outdoor = np.convolve(outdoor, np.ones(k) / k, "same")
amb += bed * outdoor[:, None]
# clip ambience under non-dialogue shots (J/L-cut overlap 0.25 s each side)
for i, g in (("02", -4), ("03", -2), ("04", -3), ("06", 0), ("07", -1), ("10", -6)):
    s = shot[i]; x = load(os.path.join(PUB, s["audio"]))
    a = max(0, s["srcIn"] - 0.25); b = min(len(x) / SR, s["srcIn"] + s["dur"] + 0.25)
    put(amb if i not in ("10",) else rep, fade(x[idx(a) : idx(b)], 0.25, 0.3), S(i) - (s["srcIn"] - a), db(g))
# shot 10 also carries its real wrench hits -> repair track (above), plus extra subtle ratchet clicks
for k in range(9):
    tclk = S("10") + 0.9 + k * 0.42
    n = int(0.05 * SR); t = np.arange(n) / SR
    clk = bp(rng.standard_normal(n), 2500, 7000) * np.exp(-t * 160) * 0.12
    put(rep, st(clk, 0.25), tclk)
# 07 toolbox: the clip's own clank is already in amb; add a low metallic body
put(rep, st(bp(rng.standard_normal(int(0.4 * SR)), 300, 1400) * np.exp(-np.arange(int(0.4 * SR)) / SR * 14) * 0.05, -0.2), src_t("07", 2.3))
# diesel truck engine (01), synthesized: firing pulses + rumble, passing by
def diesel(d, rpm=900, g=0.12):
    n = int(d * SR); t = np.arange(n) / SR; fr = rpm / 60 * 3
    pulse = (np.sin(2 * np.pi * fr * t) > 0.6).astype(float)
    y = lp(pulse * rng.standard_normal(n) * 0.6 + np.sin(2 * np.pi * fr * t) * 0.5, 220, 4)
    y += lp(rng.standard_normal(n), 120) * 0.4
    return y * g
eng = diesel(E("01") + 0.6); n = len(eng); t = np.arange(n) / SR
pan = np.clip((t / (E("01"))) * 1.2 - 0.4, -0.6, 0.6)
put(veh, np.stack([eng * np.cos((pan + 1) * np.pi / 4), eng * np.sin((pan + 1) * np.pi / 4)], 1) * 1.4 * np.minimum(1, t / 0.4)[:, None], 0)
# 01 tail into 02: engine winds down as the truck stops
put(veh, st(diesel(1.8, 700, 0.10) * np.linspace(1, 0, int(1.8 * SR))), S("02") - 0.2)
# 08A motorcycle: the clip's real engine & stop (L-cut tail under 08B)
s = shot["08"]; x = load(os.path.join(PUB, s["audio"]))
put(veh, fade(x[idx(s["srcIn"]) : idx(s["srcIn"] + s["dur"] + 0.6)], 0.15, 0.6), S("08"), db(-1))
# 10B: the clip's truck engine, fading as it drives away
s = shot["12"]; x = load(os.path.join(PUB, s["audio"]))[idx(0) : idx(s["dur"] + 0.8)]
gfade = np.linspace(1, 0, len(x)) ** 1.6
put(veh, x * gfade[:, None], S("12"), db(-2))
# idling truck under the night shots 03-05 (very low, keeps the world alive)
put(veh, st(diesel(E("05") - S("03"), 600, 0.025)), S("03"))

# transitions: tyre burst hiss + restrained tension impact
n = int(2.4 * SR); t = np.arange(n) / SR
hiss = bp(rng.standard_normal(n), 2500, 9000) * np.exp(-t * 1.6) * 0.07 * np.minimum(1, t / 0.01)
put(fx, st(hiss, 0.15), S("02") + 0.02)
put(fx, boom(3.0, 65, 36, 0.30), S("02") + 0.02)
put(fx, riser(1.0, 0.025), S("06") - 0.9)  # soft lift into hope
# brand reveal SFX reused from the Shot 11 reveal (code-generated originals)
sfxdir = os.path.join(PUB, "audio", "sfx")
for f_, at, g in (("whoosh-soft.wav", BRAND0 + 0.9, 0.3), ("bass-impact.wav", BRAND0 + 3.67, 0.42),
                  ("light-sweep-shimmer.wav", BRAND0 + 4.85, 0.4), ("whoosh-soft.wav", BRAND0 + 5.8, 0.28)):
    put(brandfx, load(os.path.join(sfxdir, f_)), at, g)

# ------------------------------------------------------------------ ducking & mix
def smooth(x, a=0.12, r=0.4):
    y = np.zeros_like(x); v = 0.0; ka = 1 - np.exp(-1 / (a * SR)); kr = 1 - np.exp(-1 / (r * SR))
    # vectorised in blocks for speed
    blk = 480
    for i in range(0, len(x), blk):
        tgt = x[i : i + blk].max(); k = ka if tgt > v else kr
        v = v + (tgt - v) * (1 - (1 - k) ** blk); y[i : i + blk] = v
    return y
duck_db = np.where(speech_mask == 2, -13.0, np.where(speech_mask == 1, -8.0, 0.0))
mus_gain = db(smooth(-duck_db, 0.15, 0.5) * -1)
amb_gain = db(smooth(-np.where(speech_mask > 0, -3.0, 0.0), 0.2, 0.5) * -1)
stems = {
    "01_narration_hi": narration, "02_driver_dialogue": driver, "03_mechanic_dialogue": mechanic,
    "04_music": music * mus_gain[:, None] * db(-1), "05_ambience": amb * amb_gain[:, None] * db(2),
    "06_vehicles": veh * amb_gain[:, None] * db(4), "07_repair": rep, "08_transition_fx": fx, "09_brand_fx": brandfx,
}
end = idx(DUR); fo = int(1.2 * SR)
outdir = os.path.join(PUB, "reel", "audio", "stems"); os.makedirs(outdir, exist_ok=True)
mix = np.zeros((end, 2))
for name, x in stems.items():
    x = x[:end].copy(); x[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    sf.write(os.path.join(outdir, name + ".wav"), x.astype(np.float32), SR, subtype="FLOAT"); mix += x
raw = os.path.join(outdir, "_premix.wav"); sf.write(raw, mix.astype(np.float32), SR, subtype="FLOAT")
mixdir = os.path.join(PUB, "reel", "audio", "mix"); os.makedirs(mixdir, exist_ok=True)
final = os.path.join(mixdir, "SaarthiMitra_Reel_01_Final_Audio.wav")
# two-pass loudness normalisation to -14 LUFS / -1.5 dBTP
m = subprocess.run(["ffmpeg", "-hide_banner", "-i", raw, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                   capture_output=True, text=True).stderr
j = json.loads(m[m.rindex("{") : m.rindex("}") + 1])
chain = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:"
         f"measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true,"
         "alimiter=limit=0.84:attack=2:release=60:level=false")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", chain, "-ar", str(SR), "-c:a", "pcm_s24le", final], check=True)
os.remove(raw)
print("wrote", final)
