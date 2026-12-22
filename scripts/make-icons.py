"""Draw the MelaSeek mark as PNG icons, using the geometry of public/melaseek-icon.svg."""
from PIL import Image, ImageDraw

S = 4  # supersample factor
BG = (5, 9, 8, 255)
POLYS = [
    ([(207, 157), (627, 500), (627, 712), (348, 472), (348, 800), (207, 677)], (2, 250, 81, 255)),
    ([(1048, 157), (627, 500), (627, 712), (907, 472), (907, 800), (1048, 677)], (1, 166, 101, 255)),
    ([(421, 634), (627, 811), (627, 1036), (421, 857)], (2, 250, 81, 255)),
    ([(833, 634), (627, 811), (627, 1036), (833, 857)], (1, 166, 101, 255)),
]


def draw_mark(size: int, rounded: bool) -> Image.Image:
    img = Image.new("RGBA", (size * S, size * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    box = [0, 0, size * S - 1, size * S - 1]
    if rounded:
        d.rounded_rectangle(box, radius=int(224 * S * size / 1024), fill=BG)
    else:
        d.rectangle(box, fill=BG)
    k = size * S / 1024.0
    for points, color in POLYS:
        pts = [((x * 0.96 - 28) * k, (y * 0.96 - 24) * k) for x, y in points]
        d.polygon(pts, fill=color)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    out = "public/"
    draw_mark(512, True).save(out + "icon-512.png")
    draw_mark(192, True).save(out + "icon-192.png")
    draw_mark(180, True).save(out + "apple-touch-icon.png")
    draw_mark(32, True).save(out + "favicon-32.png")
    draw_mark(16, True).save(out + "favicon-16.png")
    draw_mark(1024, True).save(out + "logo.png")
    draw_mark(1024, True).save(out + "logo-v2.png")
    ico = draw_mark(256, True)
    ico.save(out + "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (256, 256)])
    print("icons written")


if __name__ == "__main__":
    main()
