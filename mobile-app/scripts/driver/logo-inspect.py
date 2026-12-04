import sys
from PIL import Image

src = sys.argv[1]
im = Image.open(src)
print('mode', im.mode, 'size', im.size, 'has transparency:', 'A' in im.getbands())
rgb = im.convert('RGB')
w, h = rgb.size
px = rgb.load()


def is_blue(c):
    return abs(c[0] - 23) < 45 and abs(c[1] - 111) < 45 and abs(c[2] - 168) < 45


minx = miny = 10 ** 9
maxx = maxy = -1
for y in range(0, h, 2):
    for x in range(0, w, 2):
        if is_blue(px[x, y]):
            minx, maxx = min(minx, x), max(maxx, x)
            miny, maxy = min(miny, y), max(maxy, y)
print('blue bbox x', minx, maxx, 'y', miny, maxy)
print('center', (minx + maxx) / 2, (miny + maxy) / 2, 'rx', (maxx - minx) / 2, 'ry', (maxy - miny) / 2)
for pt in [(5, 5), (30, 5), (60, 5), (5, 60), (w - 10, 5), (w - 10, h - 10), (200, h - 60), (10, h // 2)]:
    print(pt, px[pt[0], pt[1]])
