"""Material textures for /he/workshops/1-on-1-sessions/ (images/1on1/).

Paper grain is taken from Gal's own watercolor sheet (images/watercolor/wide.jpg).
Washes and the pastel stroke are generated here. Fixed seed, repeatable.
Run from the repo root: python scripts/make-1on1-textures.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT = 'images/1on1'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(27)


def smooth_noise(h, w, scale):
    """Periodic (tileable) gaussian-filtered noise, zero mean, unit variance."""
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * scale) ** 2 * (fx ** 2 + fy ** 2))
    n = np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * g).real
    return (n - n.mean()) / n.std()


def blur(a, r):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), float) / 255


def save(name, rgb, alpha, q=82):
    h, w = alpha.shape
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = np.clip(rgb, 0, 255)
    out[..., 3] = np.clip(alpha * 255, 0, 255)
    Image.fromarray(out, 'RGBA').save(f'{OUT}/{name}.webp', quality=q, method=6)


# 1. cold-press paper grain, as transparent light and shade over any colour
src = Image.open('images/watercolor/wide.jpg').convert('L')
W, H = src.size
crop = src.crop((int(W * .36), int(H * .32), int(W * .36) + 384, int(H * .32) + 384))
g = np.asarray(crop, float)
hp = g - np.asarray(crop.filter(ImageFilter.GaussianBlur(7)), float)
hp /= hp.std()
hp = np.block([[hp, hp[:, ::-1]], [hp[::-1], hp[::-1, ::-1]]])
tooth = hp * .8 + smooth_noise(768, 768, 2.2) * .45
rgb = np.where(tooth[..., None] < 0, np.array([96, 78, 58]), np.array([255, 255, 255]))
alpha = np.where(tooth < 0, np.clip(-tooth * .045, 0, .13), np.clip(tooth * .16, 0, .45))
save('paper', rgb, alpha, 78)


# 2. watercolor washes: wandering edge, pooled rim, granulation
def wash(name, colors, size=900):
    yy, xx = np.mgrid[0:size, 0:size] / size * 2 - 1
    rgb = np.zeros((size, size, 3))
    alpha = np.zeros((size, size))
    for i, col in enumerate(colors):
        cx, cy = rng.uniform(-.2, .2, 2)
        dx = smooth_noise(size, size, 34) * .09 + smooth_noise(size, size, 7) * .018
        dy = smooth_noise(size, size, 34) * .09 + smooth_noise(size, size, 7) * .018
        r = np.hypot((xx - cx + dx) / rng.uniform(.6, .72), (yy - cy + dy) / rng.uniform(.5, .66))
        m = blur((r < 1).astype(float), 2.2)
        rim = np.clip(m - blur(m, 11), 0, 1) * 2.1
        body = .34 + .11 * smooth_noise(size, size, 60)
        grain = 1 + .2 * smooth_noise(size, size, 1.6)
        a = np.clip((m * body + rim * .55) * grain, 0, .9)
        new = a + alpha * (1 - a)
        rgb = (np.array(col) * a[..., None] + rgb * (alpha * (1 - a))[..., None]) / np.maximum(new, 1e-6)[..., None]
        alpha = new
    save(name, rgb, alpha)


wash('wash-teal', [(116, 172, 170), (58, 124, 136), (150, 188, 160)])
wash('wash-warm', [(238, 188, 103), (230, 142, 116), (214, 112, 118)])

# 3. mottled pigment for the deep teal band (tileable)
n = smooth_noise(768, 768, 46) * .75 + smooth_noise(768, 768, 11) * .35 + smooth_noise(768, 768, 1.5) * .3
rgb = np.where(n[..., None] > 0, np.array([104, 168, 166]), np.array([3, 22, 28]))
save('pigment', rgb, np.clip(np.abs(n) * .12, 0, .3), 76)

# 4. soft wet-on-wet bleed above and below the teal band (tiles sideways):
#    long slow swells and translucent glazes, no jagged or ruled line
h, w = 96, 1600
yy = np.arange(h)[:, None].astype(float)
a = np.zeros((h, w))
for mid, soft, op in ((34, 22, .22), (56, 15, .38), (74, 10, 1.0)):
    wave = smooth_noise(1, w, 110)[0] * 8 + smooth_noise(1, w, 45)[0] * 2.5
    t = np.clip((yy - (mid + wave[None, :])) / soft + .5, 0, 1)
    layer = t * t * (3 - 2 * t) * op
    a = layer + a * (1 - layer)
fade = np.clip((yy - 4) / 24, 0, 1)
mottle = 1 + .34 * smooth_noise(h, w, 13) + .12 * smooth_noise(h, w, 1.4)
a = np.clip(a * np.where(a < .97, mottle, 1), 0, 1) * fade
a[-8:] = 1
save('edge', np.zeros((h, w, 3)) + np.array([23, 53, 57]), a, 92)

# 5. one oil-pastel stroke: broken colour that catches the paper tooth
h, w = 40, 360
x = np.linspace(0, 1, w)
mid = h / 2 + np.sin(x * np.pi * 1.3) * -5 + 2
half = 8 * np.clip(np.sin(x * np.pi) * 2.4, 0, 1) ** .6
d = np.abs(np.arange(h)[:, None] - mid[None, :]) + smooth_noise(h, w, 1.2) * 1.6
body = np.clip((half[None, :] - d) / 2.5, 0, 1)
teeth = np.clip(.72 + .5 * smooth_noise(h, w, 1.0), 0, 1)
save('pastel', np.zeros((h, w, 3)) + np.array([217, 131, 98]), body * teeth * .92, 90)

for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(f'{OUT}/{f}') // 1024, 'KB')
