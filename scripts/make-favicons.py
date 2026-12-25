"""Build the MelaSeek favicons from the geometry of public/melaseek-icon.svg.

The mark keeps its original shape and colours. The dark background fills the
whole square canvas, and the M is centred at 65% of the canvas width, so the
circles of Google and of the browser tabs do not crop it.
"""
import io
import os
import shutil
import struct

from PIL import Image, ImageDraw

S = 8  # supersample factor
BG = (5, 9, 8, 255)  # #050908, the background of public/melaseek-icon.svg
GREEN = (2, 250, 81, 255)  # #02FA51
DEEP = (1, 166, 101, 255)  # #01A665

# Polygon points are copied from public/melaseek-icon.svg.
POLYS = [
    ([(207, 157), (627, 500), (627, 712), (348, 472), (348, 800), (207, 677)], GREEN),
    ([(1048, 157), (627, 500), (627, 712), (907, 472), (907, 800), (1048, 677)], DEEP),
    ([(421, 634), (627, 811), (627, 1036), (421, 857)], GREEN),
    ([(833, 634), (627, 811), (627, 1036), (833, 857)], DEEP),
]

# The svg group: <g transform="translate(-28 -24) scale(0.96)">
SVG = [(x * 0.96 - 28, y * 0.96 - 24) for points, _ in POLYS for x, y in points]
MIN_X = min(x for x, _ in SVG)
MAX_X = max(x for x, _ in SVG)
MIN_Y = min(y for _, y in SVG)
MAX_Y = max(y for _, y in SVG)
MARK_W = MAX_X - MIN_X
MARK_H = MAX_Y - MIN_Y

MARK_SHARE = 0.65  # the M takes 65% of the canvas width


def draw_mark(size: int) -> Image.Image:
    """One square icon: full-bleed dark background, mark centred."""
    big = size * S
    img = Image.new("RGBA", (big, big), BG)
    d = ImageDraw.Draw(img)
    k = big * MARK_SHARE / MARK_W
    cx = big / 2
    cy = big / 2
    for points, color in POLYS:
        pts = [
            (cx + ((x * 0.96 - 28) - (MIN_X + MARK_W / 2)) * k,
             cy + ((y * 0.96 - 24) - (MIN_Y + MARK_H / 2)) * k)
            for x, y in points
        ]
        d.polygon(pts, fill=color)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    out = "public/icons/"
    os.makedirs(out, exist_ok=True)
    icons = {
        "favicon-48.png": 48,
        "favicon-192.png": 192,
        "favicon-512.png": 512,
        "apple-touch-icon.png": 180,
    }
    for name, size in icons.items():
        draw_mark(size).save(out + name)

    # The .ico holds 16, 32 and 48, each frame drawn at its own size.
    sizes = (16, 32, 48)
    frames = [draw_mark(s) for s in sizes]
    payload = []
    for frame in frames:
        buf = io.BytesIO()
        frame.save(buf, format="PNG")
        payload.append(buf.getvalue())
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = b""
    for size, data in zip(sizes, payload):
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    with open(out + "favicon.ico", "wb") as f:
        f.write(header + entries + b"".join(payload))

    # Keep /favicon.ico working for clients that ask for it directly.
    shutil.copyfile(out + "favicon.ico", "public/favicon.ico")

    print("icons written: mark width %.1f%% of canvas" % (MARK_SHARE * 100))


if __name__ == "__main__":
    main()
