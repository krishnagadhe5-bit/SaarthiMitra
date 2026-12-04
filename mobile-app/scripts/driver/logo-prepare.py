"""
Prepares the official SaarthiMitra logo for the app.

The supplied image (RGB, no transparency) has a checkerboard background baked into its pixels and an
"AI-generated content" watermark outside the circle. This script does NOT redraw anything: it finds the
logo's blue ring, keeps every pixel inside it exactly as supplied, and makes everything outside the ring
transparent (which removes the checkerboard and the watermark).

    python scripts/logo-prepare.py <source image> <output png>
"""
import math
import sys
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
w, h = im.size
px = im.load()


def is_ring(c):
    return abs(c[0] - 23) < 40 and abs(c[1] - 111) < 40 and abs(c[2] - 168) < 40


# 1. rough geometry from the blue ring
xs, ys = [], []
for y in range(0, h, 3):
    for x in range(0, w, 3):
        if is_ring(px[x, y]):
            xs.append(x)
            ys.append(y)
cx0 = (min(xs) + max(xs)) / 2
r0 = (max(xs) - min(xs)) / 2
# the ring's top edge is clean (the bottom has the watermark neighbourhood), so derive cy from the top
cy0 = min(ys) + r0


# 2. refine centre + outer radius by marching outwards along many angles to the last ring-coloured pixel
def outer_radius(cx, cy, ang):
    best = 0
    r = r0 - 120
    while r < r0 + 60:
        x = int(round(cx + r * math.cos(ang)))
        y = int(round(cy + r * math.sin(ang)))
        if 0 <= x < w and 0 <= y < h and is_ring(px[x, y]):
            best = r
        r += 1
    return best


pts = []
for i in range(0, 360, 6):
    ang = math.radians(i)
    r = outer_radius(cx0, cy0, ang)
    if r:
        pts.append((cx0 + r * math.cos(ang), cy0 + r * math.sin(ang)))
cx = sum(p[0] for p in pts) / len(pts)
cy = sum(p[1] for p in pts) / len(pts)
rad = sorted(math.hypot(p[0] - cx, p[1] - cy) for p in pts)
R = rad[len(rad) // 2]
print('refined centre', round(cx, 1), round(cy, 1), 'outer radius', round(R, 1), 'samples', len(pts))

# 3. crop to the circle and apply a circular alpha (2 px soft edge just inside the ring edge)
pad = 2
box = (int(cx - R) - pad, int(cy - R) - pad, int(cx + R) + pad + 1, int(cy + R) + pad + 1)
crop = im.crop(box)
cw, ch = crop.size
ccx, ccy = cx - box[0], cy - box[1]
rgba = Image.new('RGBA', crop.size)
cp = crop.load()
op = rgba.load()
edge = R - 1.0
for y in range(ch):
    for x in range(cw):
        d = math.hypot(x - ccx, y - ccy)
        if d <= edge - 2:
            a = 255
        elif d >= edge:
            a = 0
        else:
            a = int(255 * (edge - d) / 2)
        c = cp[x, y]
        op[x, y] = (c[0], c[1], c[2], a)
size = 1024
rgba = rgba.resize((size, int(size * ch / cw)), Image.LANCZOS)
rgba.save(out, optimize=True)
print('saved', out, rgba.size)
