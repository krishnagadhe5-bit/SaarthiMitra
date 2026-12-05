"""Split the official round logo into the pieces used by the "handshake" reveal.

    python scripts/prepare_logo_split.py public/brand/saarthimitra-icon.png public/brand/split

Writes four 1024x1024 transparent PNGs that share the logo's coordinate
system, so stacking them at the same position rebuilds the logo (apart from the filled-in forearm, see below):

    left-base.png     left half of the blue ring + white background
    right-base.png    right half of the blue ring + white background
    left-figure.png   the blue person (whole figure, including the hand that
                      reaches past the centre line)
    right-figure.png  the orange person (whole figure, including its hand)

Nothing is recoloured: each figure pixel keeps the logo's own colour, with
alpha taken from how far it is from the white background, so the pieces
recombine to the original image. The script prints the reconstruction error.
"""
import os
import sys

import numpy as np
from PIL import Image

src, out_dir = sys.argv[1], sys.argv[2]
os.makedirs(out_dir, exist_ok=True)

im = np.asarray(Image.open(src).convert("RGBA")).astype(np.float64)
h, w = im.shape[:2]
rgb, alpha = im[..., :3], im[..., 3]
cx, cy = w / 2, h / 2
yy, xx = np.mgrid[0:h, 0:w]
radius = np.hypot(xx + 0.5 - cx, yy + 0.5 - cy)

RING_INNER = 0.867 * (w / 2)  # inside the blue ring (ring is ~60 px of 512)
interior = radius < RING_INNER

R, G, B = rgb[..., 0], rgb[..., 1], rgb[..., 2]
# Coverage of a coloured figure over the white background (0 = white, 1 = solid).
cover = np.clip((255 - np.minimum(np.minimum(R, G), B)) / 255 * 1.0, 0, 1)
cover = np.clip((cover - 0.02) / 0.98, 0, 1)  # treat near-white JPEG noise as white
is_blue = B > R  # blue person; otherwise orange person

def figure(mask):
    a = np.where(interior & mask, cover, 0.0)
    safe = np.maximum(a, 1e-6)[..., None]
    col = np.clip((rgb - (1 - a[..., None]) * 255) / safe, 0, 255)
    out = np.zeros((h, w, 4))
    out[..., :3] = np.where(a[..., None] > 0, col, 0)
    out[..., 3] = a * 255
    return out

base = im.copy()
base[interior, :3] = 255  # white disc, people removed
left_base = base.copy()
left_base[xx >= cx, 3] = 0
right_base = base.copy()
right_base[xx < cx, 3] = 0

# In the logo, the orange hand covers part of the blue person's forearm.
# When the halves are apart that would leave the blue hand floating, so the
# hidden forearm segment is filled in (in the blue person's own colour) under
# the figure. When the halves meet, the video switches back to the untouched
# original logo, so the final frame is exactly the official artwork.
from PIL import ImageDraw  # noqa: E402

BRIDGE = [(484, 539), (537, 633), (475, 695), (399, 607)]  # in 1024 px logo space
SS = 4
bridge_mask = Image.new("L", (w * SS, h * SS), 0)
ImageDraw.Draw(bridge_mask).polygon([(x * w / 1024 * SS, y * h / 1024 * SS) for x, y in BRIDGE], fill=255)
bridge_a = np.asarray(bridge_mask.resize((w, h), Image.LANCZOS)).astype(np.float64) / 255
blue_px = rgb[interior & is_blue & (cover > 0.95)]
blue_col = np.median(blue_px, axis=0)
left_fig = figure(is_blue)
# Bridge drawn on top; it overlaps a few px into the solid arm and hand, so
# no anti-aliased edge (seam) is left between them.
fa = left_fig[..., 3:4] / 255
ba = bridge_a[..., None]
oa = ba + fa * (1 - ba)
left_fig[..., :3] = (blue_col * ba + left_fig[..., :3] * fa * (1 - ba)) / np.maximum(oa, 1e-6)
left_fig[..., 3] = oa[..., 0] * 255

pieces = {
    "left-base.png": left_base,
    "right-base.png": right_base,
    "left-figure.png": left_fig,
    "right-figure.png": figure(~is_blue),
}
for name, arr in pieces.items():
    Image.fromarray(np.round(arr).astype(np.uint8), "RGBA").save(os.path.join(out_dir, name))

# Rebuild and compare with the original (inside the circle).
def over(dst, s):
    sa = s[..., 3:4] / 255
    da = dst[..., 3:4] / 255
    oa = sa + da * (1 - sa)
    oc = (s[..., :3] * sa + dst[..., :3] * da * (1 - sa)) / np.maximum(oa, 1e-6)
    return np.concatenate([oc, oa * 255], axis=-1)

acc = np.zeros((h, w, 4))
pieces_for_check = {**pieces, "left-figure.png": figure(is_blue)}
for name in ["left-base.png", "right-base.png", "left-figure.png", "right-figure.png"]:
    if name == "left-figure.png":
        acc = over(acc, pieces_for_check[name])
        continue
    acc = over(acc, np.asarray(Image.open(os.path.join(out_dir, name))).astype(np.float64))
inside = alpha > 250
err = np.abs(acc[..., :3] - rgb)[inside]
print(f"saved to {out_dir}; reconstruction error mean {err.mean():.2f}, 99.9th pct {np.percentile(err, 99.9):.1f} (0-255)")
