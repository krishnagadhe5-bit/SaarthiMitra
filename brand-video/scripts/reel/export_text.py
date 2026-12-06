"""Writes the SRT, the Hindi transcript, the narration recording sheet and
Editing_Timeline.json from src/reel/timeline.json.
Usage: python scripts/reel/export_text.py <output folder>"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
T = json.load(open(os.path.join(ROOT, "src", "reel", "timeline.json"), encoding="utf-8"))
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
def ts(t, sep=","):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"
with open(os.path.join(out, "SaarthiMitra_Reel_01_English.srt"), "w", encoding="utf-8") as f:
    for i, c in enumerate(T["subtitles"], 1):
        f.write(f"{i}\n{ts(c['start'])} --> {ts(c['end'])}\n{c['text']}\n\n")
lines = [(n["start"], n["start"] + n["dur"], "Narrator", n["hi"], n["en"], n["placeholder"]) for n in T["narration"]]
lines += [(d["start"], d["end"], d["speaker"].capitalize(), d["hi"], d["en"], None) for d in T["dialogue"]]
lines.sort()
with open(os.path.join(out, "SaarthiMitra_Reel_01_Hindi_Transcript.txt"), "w", encoding="utf-8") as f:
    f.write("SaarthiMitra Reel 01 - Hindi transcript (timeline times, h:m:s.ms)\n")
    f.write("Narrator = off-screen voice-over. Driver/Mechanic = original on-camera dialogue.\n")
    f.write("NOTE: dialogue text is the scripted line; it has not yet been checked against the audio by speech recognition.\n\n")
    for a, b, who, hi, en, ph in lines:
        tag = " [narration not recorded yet: timed slot]" if ph else ""
        f.write(f"[{ts(a, '.')} - {ts(b, '.')}] {who}: {hi}{tag}\n    ({en})\n")
with open(os.path.join(out, "Narration_Recording_Sheet.md"), "w", encoding="utf-8") as f:
    f.write("# Reel 01 narration: recording sheet\n\nVoice: mature Indian male, deep and warm, natural Hindi, calm TV-commercial delivery. "
            "Not rushed: the slot lengths below are targets, a few tenths of a second either way is fine because the edit is rebuilt from the real takes.\n\n"
            "Record each line as its own file, mono or stereo, 48 kHz WAV, about 0.2 s of room tone before and after, peaks around -6 dBFS, "
            "close mic in a quiet, soft-furnished room. Save as `public/reel/audio/narration/<ID>.wav` and re-run the build.\n\n"
            "| ID | Plays over | Target length | Hindi | Meaning / delivery |\n|---|---|---|---|---|\n")
    shots = {s["id"]: s for s in T["shots"]}
    for n in T["narration"]:
        over = shots[n["shot"]]["title"] if n["shot"] in shots else "Brand reveal"
        f.write(f"| {n['id']} | {over} | {n['dur']:.1f} s | {n['hi']} | {n['en']} |\n")
edl = {"project": "SaarthiMitra Reel 01", "fps": T["fps"], "resolution": [T["width"], T["height"]], "duration_sec": T["duration"],
       "tracks": {"video": [{"beat": s["beat"], "title": s["title"], "source": f"Shot {int(s['id'])}.mp4", "source_in": s["srcIn"],
                             "source_out": round(s["srcIn"] + s["dur"], 3), "timeline_in": s["start"], "timeline_out": round(s["start"] + s["dur"], 3),
                             "transition_in": "cut"} for s in T["shots"]] +
                  [{"beat": "11", "title": "Brand reveal (Remotion Shot11BrandReveal components)", "source": "remotion:BrandReveal",
                    "source_in": T["brand"]["skip"], "timeline_in": T["brand"]["start"], "timeline_out": T["duration"],
                    "transition_in": f"crossfade {T['brand']['overlap']} s"}],
                  "narration": T["narration"], "dialogue": T["dialogue"], "subtitles": T["subtitles"],
                  "labels": [T["conceptLabel"], {"text": "Concept Film — Service Under Development", "where": "brand end card",
                                                 "timeline_in": round(T["brand"]["start"] - T["brand"]["skip"] + T["brand"]["endCard"]["disclosure"], 3)}]}}
json.dump(edl, open(os.path.join(out, "Editing_Timeline.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("exported to", out)
