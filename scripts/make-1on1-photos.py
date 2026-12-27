"""Photos, masks and table cloth for /he/workshops/1-on-1-sessions/ (images/1on1/).

Originals are only read. Run from the repo root:
  python scripts/make-1on1-photos.py "<folder with Gal's photos>"
"""
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

OUT = 'images/1on1'
SRC = sys.argv[1]
rng = np.random.default_rng(31)


def find(name):
    hits = [p for p in glob.glob(os.path.join(glob.escape(SRC), '**', '*'), recursive=True)
            if os.path.basename(p) == name]
    assert hits, name
    return ImageOps.exif_transpose(Image.open(hits[0])).convert('RGB')


def grade(im, gamma=1.0, neutral=0.5, sat=1.04, contrast=1.04):
    """Lift shadows and take out part of the warm indoor cast, measured on the brightest pixels."""
    a = np.asarray(im, float) / 255
    lum = a.mean(axis=2)
    whites = a[lum > np.percentile(lum, 97)].mean(axis=0)
    gain = (whites.mean() / whites) ** neutral
    a = np.clip(a * gain, 0, 1) ** gamma
    out = Image.fromarray((a * 255).astype(np.uint8))
    out = ImageEnhance.Contrast(out).enhance(contrast)
    return ImageEnhance.Color(out).enhance(sat)


def save(im, name, width):
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1, percent=45, threshold=2))
    im.save(f'{OUT}/{name}.webp', quality=84, method=6)
    print(name, im.size, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB')


hello = find('20261123_085652 copy.png')
save(grade(hello, gamma=.9, neutral=.45), 'hello', 1300)

table = grade(find('20261123_083917 copy.jpg'), gamma=.86, neutral=.6, sat=1.07)
W, H = table.size
save(table, 'table-spread', 1600)
save(table.crop((int(W * .735), int(H * .165), int(W * .952), int(H * .655))), 'flame', 800)

sea = find('A5_flyer_23-11-26.png')
save(grade(sea, neutral=.2, sat=1.05, contrast=1.02), 'sea', 1400)


# soft watercolor-shaped masks: no frame and no straight line around a photograph
def smooth_noise(h, w, scale):
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * scale) ** 2 * (fx ** 2 + fy ** 2))
    n = np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * g).real
    return (n - n.mean()) / n.std()


def mask(name, w, h):
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    xx = xx / w * 2 - 1
    yy = yy / h * 2 - 1
    dx = smooth_noise(h, w, 70) * .045 + smooth_noise(h, w, 16) * .016
    dy = smooth_noise(h, w, 70) * .045 + smooth_noise(h, w, 16) * .016
    r = ((np.abs(xx + dx) / .94) ** 3 + (np.abs(yy + dy) / .93) ** 3) ** (1 / 3)
    t = np.clip((1.02 - r) / .17, 0, 1)
    a = t * t * (3 - 2 * t)
    a = np.clip(a * np.where(a < .98, 1 + .2 * smooth_noise(h, w, 9), 1), 0, 1)
    a *= np.clip((1 - np.maximum(np.abs(xx), np.abs(yy))) / .03, 0, 1)
    out = np.full((h, w, 4), 255, np.uint8)
    out[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(f'{OUT}/{name}.webp', quality=80, method=6)


mask('mask-tall', 800, 1040)
mask('mask-a', 1100, 800)
mask('mask-b', 1100, 850)

# hero and the three steps
def repo(path):
    return ImageOps.exif_transpose(Image.open(path)).convert('RGB')


studio = grade(find('_MG_5738 copy.png'), gamma=.95, neutral=.22, sat=1.0)
save(studio.crop((190, 0, 1870, 1365)), 'hero-studio', 1500)
save(grade(repo('images/workshops/monthly-main.jpg'), gamma=.92, neutral=.25), 'step-meet', 1400)
# only the painting itself, without the floor around it
save(grade(repo('images/workshops/daily-art/gallery-5.webp'), gamma=.97, neutral=.15).crop((128, 168, 1088, 835)), 'step-imagine', 1200)
save(grade(repo('images/color/hands-painting.jpg'), gamma=.93, neutral=.45), 'step-paint', 1400)

# the painting table: a dark slate surface whose edge is layered watercolor glazes
INK = np.array([24, 32, 45], float)
h, w = 260, 1600
yy = np.arange(h)[:, None].astype(float)
rgb = np.zeros((h, w, 3))
alpha = np.zeros((h, w))
for level, colour, opacity in ((62, (122, 170, 172), .26), (100, (70, 122, 136), .42),
                              (138, (44, 82, 102), .62), (178, tuple(INK), 1.0)):
    wave = smooth_noise(1, w, 85)[0] * 17 + smooth_noise(1, w, 26)[0] * 6
    warp = smooth_noise(h, w, 11) * 8 + smooth_noise(h, w, 3) * 2.2
    depth = yy + warp - (level + wave[None, :])
    body = np.clip(depth / 3 + .5, 0, 1)
    rim = body * np.exp(-np.clip(depth, 0, None) / 9)
    if opacity < 1:
        fill = body * opacity * (.62 + .5 * np.exp(-np.clip(depth, 0, None) / 46) + .07 * smooth_noise(h, w, 22))
        a = np.clip(fill + rim * .2, 0, .95)
    else:
        a = body
    new = a + alpha * (1 - a)
    rgb = (np.array(colour, float) * a[..., None] + rgb * (alpha * (1 - a))[..., None]) / np.maximum(new, 1e-6)[..., None]
    alpha = new
rgb[-24:] = INK
alpha[-24:] = 1
out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
Image.fromarray(out, 'RGBA').save(f'{OUT}/shore.webp', quality=92, method=6)

# soft irregular edge for the table photograph inside the painting frame
h, w = 1462, 1700
yy, xx = np.mgrid[0:h, 0:w].astype(float)
wx = smooth_noise(h, w, 34) * 13 + smooth_noise(h, w, 9) * 5
wy = smooth_noise(h, w, 34) * 13 + smooth_noise(h, w, 9) * 5
a = np.ones((h, w))
for dist, reach in ((xx + wx * .25, 22), (w - 1 - xx + wx, 92), (yy + wy, 78), (h - 1 - yy + wy, 70)):
    t = np.clip((dist - 4) / reach, 0, 1)
    a *= t * t * (3 - 2 * t)
out = np.full((h, w, 4), 255, np.uint8)
out[..., 3] = (a * 255).astype(np.uint8)
Image.fromarray(out, 'RGBA').resize((1000, 860), Image.LANCZOS).save(f'{OUT}/mask-table.webp', quality=82, method=6)


# the three steps: a calm, wide wet edge, with slow curves and no grain
def calm_mask(name, w, h):
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    xx = xx / w * 2 - 1
    yy = yy / h * 2 - 1
    xx = xx + smooth_noise(h, w, 95) * .022
    yy = yy + smooth_noise(h, w, 95) * .022
    r = (np.abs(xx / .95) ** 3.2 + np.abs(yy / .95) ** 3.2) ** (1 / 3.2)
    t = np.clip((1.01 - r) / .15, 0, 1)
    a = t * t * (3 - 2 * t)
    out = np.full((h, w, 4), 255, np.uint8)
    out[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(f'{OUT}/{name}.webp', quality=88, method=6)


calm_mask('mask-calm', 1100, 760)
