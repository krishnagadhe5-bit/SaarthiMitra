#!/usr/bin/env bash
# Grades and upscales the 13 approved clips for Reel 01. Originals are never changed.
# Usage: bash scripts/reel/prepare_clips.sh <folder with shot01.mp4 ... shot13.mp4>
set -euo pipefail
SRC="${1:?folder with shot01.mp4..shot13.mp4}"
OUT="$(dirname "$0")/../../public/reel"
mkdir -p "$OUT/video" "$OUT/audio/source"
declare -A G=(
[01]="eq=contrast=1.06:saturation=1.08:gamma=1.05"
[02]="eq=contrast=1.04:saturation=1.02:gamma=0.98,colorbalance=rm=-0.03:bm=0.02:rs=-0.02:bs=0.03"
[03]="eq=contrast=1.05:saturation=1.08:gamma=1.10:brightness=0.015"
[04]="eq=contrast=1.05:saturation=1.05,colorbalance=bs=0.02"
[05]="eq=contrast=1.04:saturation=1.03:gamma=0.98,colorbalance=rm=-0.02:bs=0.02"
[06]="eq=contrast=1.05:saturation=1.08:gamma=1.02,colorbalance=bs=0.025"
[07]="eq=contrast=1.05:saturation=1.05:gamma=0.97,colorbalance=bs=0.025"
[08]="eq=contrast=1.06:saturation=1.06:gamma=1.04"
[09]="eq=contrast=1.05:saturation=1.0,colorbalance=bs=0.02"
[10]="eq=contrast=1.05:saturation=1.03"
[11]="eq=contrast=1.05:saturation=1.05:gamma=1.02"
[12]="eq=contrast=1.10:saturation=1.08:brightness=-0.02,colorbalance=rh=0.02"
)
for i in "${!G[@]}"; do
  ffmpeg -v error -y -i "$SRC/shot$i.mp4" -vf "scale=1080:1920:flags=lanczos,${G[$i]},unsharp=3:3:0.25,format=yuv420p" \
    -c:v libx264 -preset slow -crf 12 -an "$OUT/video/shot$i.mp4"
done
for i in $(seq -w 1 13); do
  ffmpeg -v error -y -i "$SRC/shot$i.mp4" -vn -c:a pcm_s16le -ar 48000 "$OUT/audio/source/shot$i.wav"
done
echo "done"
