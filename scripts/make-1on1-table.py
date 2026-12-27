"""Cut the dark cloth out of the painting-table photos and give the soft edges a watercolor shape.

Writes mask-table-{wide,tall}.webp and shadow-table-{wide,tall}.webp into images/1on1.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = 'images/1on1'
rng = np.random.default_rng(11)

# outlines in photo pixels, traced over wide.jpg / tall.jpg
SHAPES = {
    'wide': dict(
        tin=(10, 72, 415, 687),
        board=[(415, 126), (447, 121), (1290, 105), (1356, 255), (1364, 330), (1385, 1404), (1372, 1417),
               (470, 1424), (322, 1422), (302, 700), (322, 682), (415, 660)],
        rag=(16, 716, 322, 1432), rag_top=[(16, 730), (80, 712), (278, 744), (322, 1432), (16, 1432)],
        towel=(1310, 346, 1668, 1430),
        jar=(1354, 41, 1551, 239),
        clip=[(1268, 110), (1322, 106), (1325, 92), (1395, 90), (1522, 205), (1520, 240), (1452, 260), (1450, 282),
              (1358, 282), (1356, 266), (1274, 266)]),
    'tall': dict(
        tin=(7, 100, 428, 741),
        board=[(432, 155), (464, 149), (1345, 134), (1413, 300), (1421, 380), (1443, 1484), (1430, 1496),
               (480, 1506), (334, 1502), (314, 752), (334, 736), (432, 715)],
        rag=(16, 774, 336, 1514), rag_top=[(16, 786), (90, 770), (288, 802), (336, 1514), (16, 1514)],
        towel=(1360, 384, 1672, 1508),
        jar=(1412, 67, 1616, 274),
        clip=[(1322, 138), (1374, 133), (1378, 120), (1452, 119), (1588, 245), (1584, 276), (1516, 292), (1512, 318),
              (1416, 318), (1412, 304), (1328, 304)]),
}


def noise(h, w, cell):
    small = rng.standard_normal((h // cell + 3, w // cell + 3)).astype(np.float32)
    big = Image.fromarray(small, 'F').resize(((w // cell + 3) * cell, (h // cell + 3) * cell), Image.BICUBIC)
    return np.asarray(big)[:h, :w]


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def draw(size, fn):
    im = Image.new('L', (size[0] * 2, size[1] * 2), 0)
    fn(ImageDraw.Draw(im))
    return im.resize(size, Image.LANCZOS)


for name, s in SHAPES.items():
    photo = Image.open(f'images/watercolor/{name}.jpg')
    W, H = photo.size
    d2 = lambda pts: [(x * 2, y * 2) for x, y in pts]

    def hard(d):
        x0, y0, x1, y1 = s['tin']
        d.rounded_rectangle((x0 * 2, y0 * 2, x1 * 2, y1 * 2), radius=100, fill=255)
        d.ellipse([v * 2 for v in s['jar']], fill=255)
        d.polygon(d2(s['clip']), fill=255)
        d.polygon(d2(s['board']), fill=255)

    def towel(d):
        d.rounded_rectangle([v * 2 for v in s['towel']], radius=96, fill=255)

    def rag(d):
        d.polygon(d2(s['rag_top']), fill=255)

    def rounded(mask, r):
        # round every corner of a shape, then leave a soft, even edge
        m = np.asarray(mask.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
        return Image.fromarray((smooth((m - .5) * 6 + .5) * 255).astype(np.uint8))

    crisp = np.asarray(draw((W, H), hard).filter(ImageFilter.GaussianBlur(.8)), np.float32) / 255
    cloth = Image.fromarray(np.maximum(np.asarray(draw((W, H), towel)), np.asarray(rounded(draw((W, H), rag), 22))))
    soft = np.asarray(cloth.filter(ImageFilter.GaussianBlur(7)), np.float32) / 255
    # only a slow, gentle wobble: like a wash that dried, never like torn paper
    wx = noise(H, W, 110) * 4
    wy = noise(H, W, 110) * 4
    yy, xx = np.mgrid[0:H, 0:W]
    soft = soft[np.clip(yy + wy.astype(int), 0, H - 1), np.clip(xx + wx.astype(int), 0, W - 1)]
    alpha = np.maximum(crisp, smooth(soft * 1.1))

    rgba = np.full((H, W, 4), 255, np.uint8)
    rgba[..., 3] = (alpha * 255).astype(np.uint8)
    Image.fromarray(rgba, 'RGBA').save(f'{OUT}/mask-table-{name}.webp', quality=90, method=6)

    a = Image.fromarray((alpha * 255).astype(np.uint8))
    blur = np.zeros((H, W), np.float32)
    blur[16:, 7:] = np.asarray(a.filter(ImageFilter.GaussianBlur(17)), np.float32)[:-16, :-7]
    shade = np.zeros((H, W, 4), np.uint8)
    shade[..., :3] = (54, 62, 74)
    shade[..., 3] = (blur * .3).astype(np.uint8)
    Image.fromarray(shade, 'RGBA').save(f'{OUT}/shadow-table-{name}.webp', quality=80, method=6)

    # proof sheet for eyes only
    paper = Image.new('RGBA', (W, H), (247, 244, 238, 255))
    paper.alpha_composite(Image.fromarray(shade, 'RGBA'))
    cut = photo.convert('RGBA')
    cut.putalpha(a)
    paper.alpha_composite(cut)
    import os
    if os.environ.get('PROOF'):
        paper.convert('RGB').save(f"{os.environ['PROOF']}/proof-{name}.jpg", quality=85)
    print(name, W, H)
