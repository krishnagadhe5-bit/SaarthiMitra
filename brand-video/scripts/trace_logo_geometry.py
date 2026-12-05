"""Trace the official round logo into vector shapes for the character reveal.

    pip install pillow numpy opencv-python-headless
    python scripts/trace_logo_geometry.py public/brand/saarthimitra-icon.png src/brand/logo-geometry.json

Output (all in the logo's own 1024 x 1024 pixel space):
  ring        centre, inner and outer radius of the blue border
  blue/orange head (circle), body (polygon, incl. arm), hand (blue only)

The video morphs the walking characters into these traced shapes, so the end
of the transformation lines up with the original artwork; the untouched PNG
is then shown on top of an identical-looking vector logo.
"""
import json
import sys

import cv2
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert("RGBA")).astype(np.float64)
h, w = im.shape[:2]
rgb = im[..., :3]
R, G, B = rgb[..., 0], rgb[..., 1], rgb[..., 2]
cx = cy = w / 2

# ---- ring radii: scan outward along many angles ----
inner, outer = [], []
for a in np.linspace(0, 2 * np.pi, 720, endpoint=False):
    prof = []
    for r in np.arange(380, 512, 0.5):
        x, y = cx + r * np.cos(a), cy + r * np.sin(a)
        xi, yi = int(x), int(y)
        if 0 <= xi < w and 0 <= yi < h:
            prof.append((r, rgb[yi, xi], im[yi, xi, 3]))
    # inner edge: last white -> blue transition; outer: alpha drops
    rs = [p[0] for p in prof]
    isblue = [p[1][2] > p[1][0] + 60 and p[1][0] < 120 for p in prof]
    iswhite = [min(p[1]) > 200 for p in prof]
    last_white = max((i for i, v in enumerate(iswhite) if v), default=None)
    if last_white is None:
        continue  # a figure touches the ring here
    j = next((i for i in range(last_white, len(prof)) if isblue[i]), None)
    k = next((i for i in range(len(prof) - 1, -1, -1) if prof[i][2] > 127), None)
    if j is not None and k is not None:
        inner.append(rs[j] - 0.5)
        outer.append(rs[k] + 0.5)
ring = {"cx": cx, "cy": cy, "inner": float(np.median(inner)), "outer": float(np.median(outer))}

# ---- figure masks (supersampled for smooth contours) ----
yy, xx = np.mgrid[0:h, 0:w]
rad = np.hypot(xx + 0.5 - cx, yy + 0.5 - cy)
cover = np.clip((255 - np.minimum(np.minimum(R, G), B)) / 255, 0, 1)
inside = rad < ring["inner"] + 3  # a little into the ring: hidden under it, no slivers
blue = np.where(inside & (B > R), cover, 0)
orange = np.where(inside & (B <= R), cover, 0)
SS = 4


def contours(cov):
    # Light blur removes JPEG ripples from the edges before tracing.
    cov = cv2.GaussianBlur(cov.astype(np.float32), (0, 0), 0.9)
    big = cv2.resize(cov, (w * SS, h * SS), interpolation=cv2.INTER_CUBIC)
    m = (big > 0.5).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    out = []
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 400 * SS * SS:
            continue
        cs, _ = cv2.findContours((lab == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        c = max(cs, key=cv2.contourArea)
        c = cv2.approxPolyDP(c, 0.35 * SS, True)[:, 0, :].astype(np.float64) / SS
        area = cv2.contourArea((c * SS).astype(np.int32)) / SS / SS
        out.append({"points": c, "area": area, "bbox": stats[i, :4] / SS})
    return sorted(out, key=lambda o: -o["area"])


def circle(c):
    pts = c["points"]
    m = cv2.moments(pts.astype(np.float32))
    return {"cx": m["m10"] / m["m00"], "cy": m["m01"] / m["m00"], "r": float(np.sqrt(c["area"] / np.pi))}


def path(c):
    p = c["points"]
    return "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in p) + " Z"


def is_head(c):
    bx, by, bw, bh = c["bbox"]
    return abs(bw - bh) < 0.12 * max(bw, bh) and c["area"] > 0.7 * np.pi * (bw / 2) ** 2


b = contours(blue)
o = contours(orange)
geo = {"size": w, "ring": ring, "blue": {}, "orange": {}}
for name, comps in (("blue", b), ("orange", o)):
    heads = [c for c in comps if is_head(c)]
    rest = [c for c in comps if not is_head(c)]
    geo[name]["head"] = circle(heads[0])
    geo[name]["body"] = path(rest[0])
    if len(rest) > 1:
        geo[name]["hand"] = path(rest[1])
    print(name, "parts:", [(round(c["area"]), [round(v) for v in c["bbox"]]) for c in comps], "head", geo[name]["head"])
print("ring", ring)
with open(dst, "w") as f:
    json.dump(geo, f, indent=1)
print("wrote", dst)
