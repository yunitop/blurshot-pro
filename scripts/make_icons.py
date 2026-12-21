#!/usr/bin/env python3
"""Generate BlurShot Pro icons (16/48/128 PNG) with Pillow.

Usage: python3 scripts/make_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

S = 1024
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")

C1 = (79, 70, 229)     # indigo
C2 = (139, 92, 246)    # violet
C3 = (236, 72, 153)    # pink


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_canvas(size):
    img = Image.new("RGBA", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            if t < 0.55:
                c = lerp(C1, C2, t / 0.55)
            else:
                c = lerp(C2, C3, (t - 0.55) / 0.45)
            px[x, y] = c + (255,)
    # soft highlight top-left
    hl = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(hl)
    d.ellipse([-size * 0.25, -size * 0.35, size * 0.55, size * 0.45], fill=(255, 255, 255, 70))
    hl = hl.filter(ImageFilter.GaussianBlur(size * 0.09))
    img = Image.alpha_composite(img, hl)
    return img


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def build_icon():
    size = S
    base = gradient_canvas(size)
    mask = rounded_mask(size, int(size * 0.23))
    base.putalpha(mask)

    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # white screenshot card
    card = [int(size * 0.205), int(size * 0.20), int(size * 0.795), int(size * 0.80)]
    # subtle shadow under the card
    sh = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sh)
    ds.rounded_rectangle([card[0], card[1] + int(size * 0.03), card[2], card[3] + int(size * 0.03)],
                         radius=int(size * 0.085), fill=(17, 24, 39, 110))
    sh = sh.filter(ImageFilter.GaussianBlur(size * 0.035))
    base = Image.alpha_composite(base, Image.composite(sh, Image.new("RGBA", (size, size), (0, 0, 0, 0)), mask))

    d.rounded_rectangle(card, radius=int(size * 0.085), fill=(255, 255, 255, 250))

    # text lines
    ink = (203, 213, 225, 255)
    d.rounded_rectangle([int(size * 0.28), int(size * 0.295), int(size * 0.60), int(size * 0.345)],
                        radius=int(size * 0.025), fill=ink)
    d.rounded_rectangle([int(size * 0.28), int(size * 0.395), int(size * 0.47), int(size * 0.443)],
                        radius=int(size * 0.024), fill=(226, 232, 240, 255))

    # mosaic patch (4 columns x 5 rows) on the lower right of the card
    palette = [
        (79, 70, 229), (129, 140, 248), (167, 139, 250), (196, 181, 253),
        (99, 102, 241), (139, 92, 246), (236, 72, 153), (244, 114, 182),
        (129, 140, 248), (79, 70, 229), (167, 139, 250), (99, 102, 241),
        (196, 181, 253), (236, 72, 153), (139, 92, 246), (167, 139, 250),
        (99, 102, 241), (129, 140, 248), (79, 70, 229), (236, 72, 153),
    ]
    gx0, gy0 = int(size * 0.50), int(size * 0.47)
    cols, rows = 4, 5
    cell = int(size * 0.054)
    for r in range(rows):
        for c in range(cols):
            idx = (r * cols + c) % len(palette)
            col = palette[idx] + (255,)
            pad = int(size * 0.005)
            x0 = gx0 + c * cell + pad
            y0 = gy0 + r * cell + pad
            x1 = gx0 + (c + 1) * cell - pad
            y1 = gy0 + (r + 1) * cell - pad
            d.rounded_rectangle([x0, y0, x1, y1], radius=int(size * 0.012), fill=col)

    # loose mosaic pixels floating off the top-right of the card
    d.rounded_rectangle([int(size * 0.70), int(size * 0.15), int(size * 0.76), int(size * 0.21)],
                        radius=int(size * 0.012), fill=(255, 255, 255, 230))
    d.rounded_rectangle([int(size * 0.78), int(size * 0.21), int(size * 0.84), int(size * 0.27)],
                        radius=int(size * 0.012), fill=(255, 255, 255, 170))
    d.rounded_rectangle([int(size * 0.68), int(size * 0.09), int(size * 0.72), int(size * 0.13)],
                        radius=int(size * 0.009), fill=(255, 255, 255, 140))

    # sparkle top-right
    cx, cy, r = int(size * 0.80), int(size * 0.155), int(size * 0.055)
    d.polygon([
        (cx, cy - r), (cx + r * 0.28, cy - r * 0.28), (cx + r, cy), (cx + r * 0.28, cy + r * 0.28),
        (cx, cy + r), (cx - r * 0.28, cy + r * 0.28), (cx - r, cy), (cx - r * 0.28, cy - r * 0.28)
    ], fill=(255, 255, 255, 235))

    out = Image.alpha_composite(base, layer)
    # re-apply rounded mask so glow/pixels never leak outside the tile
    out.putalpha(mask)
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    icon = build_icon()
    for s in (128, 48, 16):
        res = icon.resize((s, s), Image.LANCZOS)
        path = os.path.join(OUT_DIR, f"icon{s}.png")
        res.save(path, "PNG", optimize=True)
        print("wrote", path, os.path.getsize(path), "bytes")
    # 512 preview for store / README
    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT_DIR, "icon512-preview.png"), "PNG", optimize=True)


if __name__ == "__main__":
    main()
