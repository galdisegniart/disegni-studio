# Soft watercolor edges between the sections of the 1-on-1 landing page.
# Each image is a tileable alpha mask: a calm wavy wash, with a lighter second wash above it.
import numpy as np
from PIL import Image, ImageFilter

W, H = 1600, 90

def wave(seed, base, amp):
    rng = np.random.default_rng(seed)
    x = np.arange(W) / W * 2 * np.pi
    y = np.zeros(W)
    for k, a in ((2, 1.0), (3, .6), (5, .35), (11, .12), (23, .05)):
        y += a * np.sin(k * x + rng.uniform(0, 2 * np.pi))
    return base + amp * y / np.abs(y).max()

def edge(seed):
    yy = np.arange(H)[:, None]
    soft = lambda line, blur: np.clip((yy - line[None, :]) / blur + .5, 0, 1)
    main = soft(wave(seed, 58, 20), 3.0)
    halo = soft(wave(seed + 7, 36, 22), 9.0) * .48
    alpha = 1 - (1 - main) * (1 - halo)
    alpha[-6:] = 1
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    im.putalpha(Image.fromarray((alpha * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(.6)))
    return im

for name, seed in (("edge-a", 4), ("edge-b", 19)):
    edge(seed).save(f"images/1on1/{name}.webp", quality=90, method=6)
    print(name, "ok")
