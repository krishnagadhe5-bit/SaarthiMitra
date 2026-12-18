"""Optional helper: turn a square-ish logo JPEG with a white page around a
circular badge into a transparent PNG (circle crop only; colours, proportions
and design are untouched).

    pip install pillow numpy
    python scripts/prepare_logo.py path\\to\\logo.jpg public\\brand\\saarthimitra-icon.png

If your new logo is already a transparent PNG, skip this and just copy it into
public/brand/ and update brand.logo.src in src/brand/brand.config.ts.
"""
import sys

import numpy as np
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
a = np.asarray(im).astype(int)
ys, xs = np.where(a.sum(axis=2) < 600)  # non-white pixels
cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
r = min(xs.max() - xs.min(), ys.max() - ys.min()) / 2 - 4  # inset to drop the JPEG halo
crop = im.crop((int(cx - r), int(cy - r), int(cx + r), int(cy + r)))
s = crop.size[0]
mask = Image.new("L", (s * 4, s * 4), 0)
ImageDraw.Draw(mask).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
crop = crop.convert("RGBA")
crop.putalpha(mask.resize((s, s), Image.LANCZOS))
crop.resize((1024, 1024), Image.LANCZOS).save(dst)
print("saved", dst)
