# Watercolor-splash masks for the three "how it works" photos (same family as mask-a / mask-b).
import numpy as np
from PIL import Image

def noise(rng, h, w, scale):
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * scale) ** 2 * (fx ** 2 + fy ** 2))
    n = np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * g).real
    return (n - n.mean()) / n.std()

def mask(name, w, h, seed):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    xx = xx / w * 2 - 1
    yy = yy / h * 2 - 1
    dx = noise(rng, h, w, 70) * .05 + noise(rng, h, w, 16) * .017
    dy = noise(rng, h, w, 70) * .05 + noise(rng, h, w, 16) * .017
    r = ((np.abs(xx + dx) / .96) ** 3.4 + (np.abs(yy + dy) / .95) ** 3.4) ** (1 / 3.4)
    t = np.clip((1.02 - r) / .16, 0, 1)
    a = t * t * (3 - 2 * t)
    a = np.clip(a * np.where(a < .98, 1 + .22 * noise(rng, h, w, 9), 1), 0, 1)
    a *= np.clip((1 - np.maximum(np.abs(xx), np.abs(yy))) / .03, 0, 1)
    out = np.full((h, w, 4), 255, np.uint8)
    out[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(out, "RGBA").save(f"images/1on1/{name}.webp", quality=80, method=6)

mask("mask-step-1", 1100, 700, 5)
mask("mask-step-2", 1100, 770, 12)
mask("mask-step-3", 1100, 740, 31)
