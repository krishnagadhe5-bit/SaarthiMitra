"""Builds the single source of truth for Reel 01: src/reel/timeline.json.

Every shot, narration line, dialogue line, subtitle cue, label and sound cue
is placed here. Remotion (video) and mix_audio.py (sound) both read it.
Edit the SHOTS / NARRATION tables and re-run:  python scripts/reel/build_timeline.py
"""
import json, os, re, wave
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FPS = 30

# id, beat, source file, source in (s), duration (s), title
SHOTS = [
    ("01", "01",  "shot01", 0.00, 4.8, "Truck travelling at night"),
    ("02", "02",  "shot02", 0.80, 2.8, "Tyre breakdown"),
    ("03", "03",  "shot03", 0.20, 4.9, "Stranded truck"),
    ("04", "04",  "shot04", 0.00, 6.4, "Driver inspecting the damaged tyre"),
    ("05", "05",  "shot05", 0.05, 5.75, "Driver phones for help (original dialogue)"),
    ("06", "06",  "shot06", 1.00, 4.6, "Mechanic receives the request"),
    ("07", "07",  "shot07", 0.60, 4.4, "Mechanic lifts his toolbox"),
    ("08", "08A", "shot08", 0.00, 4.6, "Mechanic arrives on motorcycle"),
    ("09", "08B", "shot09", 0.00, 5.2, "Mechanic reassures the driver (original dialogue)"),
    ("10", "09",  "shot10", 0.40, 5.2, "Mechanic repairs the tyre"),
    ("11", "10A", "shot11", 0.00, 5.6, "Repair done, thanks (original dialogue)"),
    ("12", "10B", "shot12", 0.00, 5.2, "Journey resumes"),
]
BRAND = {"beat": "11", "title": "SaarthiMitra brand reveal", "overlap": 0.8,
         "skip": 0.5,     # seconds trimmed off the start of the 8 s reveal (empty road)
         "dur": 10.6}     # includes the end-card hold
# Reveal cues (seconds inside the original 8 s reveal) shifted later in the Reel so
# the narration subtitle has room before COMING SOON / disclosure appear.
BRAND_END_CARD = {"comingSoon": 8.6, "disclosure": 8.9}

NARRATION = [  # id, shot, offset in shot (s), placeholder length (s), Hindi, English cues
    ("N01", "01", 0.55, 3.7, "सफर कितना भी लंबा हो, मुश्किलें कभी बताकर नहीं आतीं।",
        ["No matter how long the journey,", "trouble never comes with a warning."]),
    ("N03", "03", 0.35, 4.4, "सुनसान रास्ता... बंद पड़ी गाड़ी... और मदद का कोई पता नहीं।",
        ["A deserted road... a broken-down truck...", "and no help in sight."]),
    ("N04", "04", 0.25, 5.9, "जब बीच रास्ते में गाड़ी खराब हो जाए, तो सबसे बड़ा सवाल होता है... अब मदद कहाँ मिलेगी?",
        ["When your vehicle breaks down midway,", "the biggest question is...", "where will you find help?"]),
    ("N06", "06", 0.70, 3.7, "इसी परेशानी का समाधान लेकर आ रहा है... सारथी मित्र।",
        ["SaarthiMitra is being built", "to solve this very problem."]),
    ("N07", "07", 0.30, 3.8, "हमारा उद्देश्य है, हर ड्राइवर को सही मैकेनिक से जोड़ना।",
        ["Our mission is to connect every driver", "with the right mechanic."]),
    ("N09", "10", 0.45, 4.3, "क्योंकि हर रुका हुआ पहिया, किसी की रुकी हुई रोज़ी-रोटी है।",
        ["Because every stopped wheel means", "someone's livelihood is on hold."]),
    ("N10B", "12", 0.50, 3.7, "सफर आपका है... साथ निभाने का संकल्प हमारा।",
        ["It's your journey.", "Our commitment is to stand by you."]),
    ("N11", "BRAND", 3.7, 4.3, "सारथी मित्र... हर सफर में साथ निभाने का एक नया संकल्प।",
        ["SaarthiMitra — a new commitment", "to stand by you on every journey."]),
]

# Original on-camera dialogue. Times are inside the SOURCE clip (speech onsets
# measured from the clip audio). Text = scripted line, pending transcript check.
DIALOGUE = [
    ("D05a", "05", "driver",   0.28, 2.98, "भाई, गाड़ी का टायर पंचर हो गया है।", "Brother, my truck has a flat tyre."),
    ("D05b", "05", "driver",   3.96, 5.46, "आसपास कोई मैकेनिक मिलेगा क्या?", "Is there a mechanic nearby?"),
    ("D08a", "09", "mechanic", 0.18, 2.20, "भाईसाहब, चिंता मत करो।", "Don't worry, brother."),
    ("D08b", "09", "mechanic", 3.12, 4.78, "मैं आ गया हूँ, अभी गाड़ी देखता हूँ।", "I'm here now. Let me check your truck."),
    ("D10a", "11", "mechanic", 0.00, 0.72, "हो गया भाईसाहब,", "It's done, brother."),
    ("D10b", "11", "mechanic", 1.22, 2.94, "अब आप आराम से अपना सफर जारी रख सकते हैं।", "You can continue your journey now."),
    ("D10c", "11", "driver",   4.50, 5.28, "बहुत-बहुत धन्यवाद भाई!", "Thank you so much, brother!"),
]

CONCEPT_LABEL = ("06", "12")  # shown from the start of shot 06 to the end of shot 12 (10B)

def wav_len(p):
    try:
        with wave.open(p) as w: return w.getnframes() / w.getframerate()
    except Exception: return None

def r(x): return round(x, 3)

def build():
    t = 0.0; shots = []; at = {}
    for sid, beat, src, sin, dur, title in SHOTS:
        shots.append({"id": sid, "beat": beat, "title": title, "src": f"reel/video/{src}.mp4",
                      "audio": f"reel/audio/source/{src}.wav", "srcIn": sin, "start": r(t), "dur": dur})
        at[sid] = shots[-1]; t += dur
    bstart = t - BRAND["overlap"]
    brand = {**BRAND, "start": r(bstart), "endCard": BRAND_END_CARD}
    at["BRAND"] = {"start": bstart, "dur": BRAND["dur"]}
    total = r(bstart + BRAND["dur"])

    narr = []; cues = []
    for nid, shot, off, plen, hi, en in NARRATION:
        f = f"reel/audio/narration/{nid}.wav"
        real = wav_len(os.path.join(ROOT, "public", f))
        L = real if real else plen
        st = at[shot]["start"] + off
        narr.append({"id": nid, "shot": shot, "start": r(st), "dur": r(L), "file": f,
                     "placeholder": real is None, "hi": hi, "en": " ".join(en)})
        # split the English cues over the spoken time in proportion to length
        tot = sum(len(c) for c in en); s = st
        for c in en:
            d = L * len(c) / tot
            cues.append({"start": r(s), "end": r(s + d), "text": c, "kind": "narration", "ref": nid}); s += d
    dia = []
    for did, shot, spk, a, b, hi, en in DIALOGUE:
        sh = at[shot]; st = sh["start"] + a - sh["srcIn"]; en_t = sh["start"] + b - sh["srcIn"]
        dia.append({"id": did, "shot": shot, "speaker": spk, "start": r(st), "end": r(en_t), "hi": hi, "en": en})
        cues.append({"start": r(max(st, sh["start"])), "end": r(en_t), "text": en, "kind": spk, "ref": did})
    cues.sort(key=lambda c: c["start"])
    # readability: hold each cue >= 1.0 s and up to +0.25 s after speech, never into the next cue
    for i, c in enumerate(cues):
        nxt = cues[i + 1]["start"] - 0.04 if i + 1 < len(cues) else total
        c["end"] = r(min(max(c["end"] + 0.25, c["start"] + 1.0), nxt))
    label = {"start": at[CONCEPT_LABEL[0]]["start"],
             "end": r(at[CONCEPT_LABEL[1]]["start"] + at[CONCEPT_LABEL[1]]["dur"]),
             "text": "Concept Visualisation"}
    out = {"fps": FPS, "width": 1080, "height": 1920, "duration": total,
           "durationInFrames": round(total * FPS), "shots": shots, "brand": brand,
           "narration": narr, "dialogue": dia, "subtitles": cues, "conceptLabel": label}
    p = os.path.join(ROOT, "src", "reel", "timeline.json")
    json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("total", total, "s,", len(cues), "subtitle cues; placeholders:",
          sum(n["placeholder"] for n in narr))

if __name__ == "__main__":
    build()
