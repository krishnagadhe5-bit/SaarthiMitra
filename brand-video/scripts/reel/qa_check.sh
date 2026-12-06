#!/usr/bin/env bash
# Automated technical QA of a rendered Reel file.
f="${1:?video file}"
echo "== $f"
ffprobe -v error -show_entries format=duration,bit_rate:stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,sample_rate,channels,display_aspect_ratio -of default=nw=1 "$f"
echo "-- faststart (moov before mdat):"; python3 - "$f" <<'PY'
import sys,struct
d=open(sys.argv[1],'rb').read(1<<20); i=0; order=[]
while i+8<=len(d):
    n,t=struct.unpack('>I4s',d[i:i+8]); order.append(t.decode('latin1'))
    if n<8: break
    i+=n
print(' -> '.join(order), '| faststart OK' if 'moov' in order and (order.index('moov') < order.index('mdat') if 'mdat' in order else True) else '| NOT faststart')
PY
echo "-- black frames (>=0.1 s):"; ffmpeg -hide_banner -nostats -i "$f" -vf "blackdetect=d=0.1:pix_th=0.05" -an -f null - 2>&1 | grep -oE "black_start:[0-9.]+ black_end:[0-9.]+ black_duration:[0-9.]+" || echo "none"
echo "-- frozen frames (>=1 s):"; ffmpeg -hide_banner -nostats -i "$f" -vf "freezedetect=n=0.001:d=1" -an -f null - 2>&1 | grep -oE "freeze_(start|duration|end): [0-9.]+" | paste -sd' ' || echo "none"
echo "-- loudness:"; ffmpeg -hide_banner -nostats -i "$f" -af ebur128=peak=true -vn -f null - 2>&1 | grep -A12 Summary | grep -E "I:|LRA:|Peak:" | tr -s ' '
echo "-- clipping (samples at full scale):"; ffmpeg -hide_banner -nostats -i "$f" -af astats=metadata=0 -vn -f null - 2>&1 | grep -E "Overall" -A20 | grep -E "Peak level dB|Number of clipped" | head -3 || true
