"""Draws the three pictures of the user guide: python3 make_images.py (needs Pillow and DejaVu fonts)."""
from PIL import Image, ImageDraw, ImageFont

SERIF = "/usr/share/fonts/TTF/DejaVuSerif.ttf"
SERIF_B = "/usr/share/fonts/TTF/DejaVuSerif-Bold.ttf"
SANS = "/usr/share/fonts/TTF/DejaVuSans.ttf"
SANS_B = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/TTF/DejaVuSansMono.ttf"
font = lambda path, size: ImageFont.truetype(path, size)

INK, PAPER, GOLD, MUTED = (24, 23, 27), (251, 249, 245), (224, 164, 88), (140, 134, 150)


def centred(draw, text, y, f, fill, width):
    box = draw.textbbox((0, 0), text, font=f)
    draw.text(((width - (box[2] - box[0])) / 2, y), text, font=f, fill=fill)


def cover():
    w, h = 800, 1200
    img = Image.new("RGB", (w, h), INK)
    d = ImageDraw.Draw(img)
    for i in range(h):  # a slow fade from the top
        shade = int(12 * (1 - i / h))
        d.line([(0, i), (w, i)], fill=(INK[0] + shade, INK[1] + shade, INK[2] + shade + 4))
    d.rectangle([60, 60, w - 60, h - 60], outline=GOLD, width=3)
    d.rectangle([76, 76, w - 76, h - 76], outline=(120, 90, 50), width=1)
    centred(d, "LEKHANI", 360, font(SERIF_B, 96), GOLD, w)
    d.line([(w / 2 - 90, 500), (w / 2 + 90, 500)], fill=GOLD, width=2)
    centred(d, "User Guide", 540, font(SERIF, 64), PAPER, w)
    centred(d, "A quiet place to write your book", 680, font(SERIF, 28), MUTED, w)
    centred(d, "a book about the app that wrote it", 1020, font(SERIF, 22), MUTED, w)
    img.save("images/cover.png", optimize=True)


def box(d, xy, title, lines, accent=GOLD):
    x, y, x2, y2 = xy
    d.rounded_rectangle(xy, 14, fill=(255, 255, 255), outline=accent, width=3)
    d.text((x + 18, y + 12), title, font=font(SANS_B, 22), fill=INK)
    for i, line in enumerate(lines):
        d.text((x + 18, y + 52 + i * 26), line, font=font(SANS, 18), fill=(70, 66, 80))


def modes():
    w, h = 1200, 420
    img = Image.new("RGB", (w, h), PAPER)
    d = ImageDraw.Draw(img)
    panels = [("Read", "the preview only", [False, True]), ("Write", "the editor only", [True, False]), ("Split", "both, side by side", [True, True])]
    for n, (name, note, parts) in enumerate(panels):
        x = 40 + n * 385
        d.rounded_rectangle([x, 30, x + 345, 300], 12, fill=(255, 255, 255), outline=MUTED, width=2)
        d.rounded_rectangle([x, 30, x + 345, 62], 12, fill=INK)
        d.rectangle([x, 50, x + 345, 62], fill=INK)
        for j, label in enumerate(["Sidebar", name]):
            pass
        d.text((x + 14, 38), name, font=font(SANS_B, 16), fill=GOLD)
        area = [x + 12, 76, x + 333, 288]
        cols = sum(parts)
        cw = (area[2] - area[0] - 10 * (cols - 1)) / cols
        cx = area[0]
        for editor in [p for p in (True, False) if parts[0 if p else 1]]:
            fill, label = ((255, 252, 240), "editor") if editor else ((240, 246, 255), "preview")
            d.rectangle([cx, area[1], cx + cw, area[3]], fill=fill, outline=(200, 196, 205))
            d.text((cx + 8, area[1] + 6), label, font=font(SANS, 14), fill=MUTED)
            for k in range(6):
                d.line([(cx + 10, area[1] + 38 + k * 24), (cx + cw - 10 - (k % 3) * 18, area[1] + 38 + k * 24)], fill=(205, 200, 210), width=5)
            cx += cw + 10
        centred_x = x + 172
        t = f"{name}: {note}"
        box_ = d.textbbox((0, 0), t, font=font(SANS, 18))
        d.text((centred_x - (box_[2] - box_[0]) / 2, 316), t, font=font(SANS, 18), fill=INK)
    d.text((40, 372), "Ctrl+1  Read      Ctrl+2  Write      Ctrl+3  Split", font=font(MONO, 18), fill=MUTED)
    img.save("images/modes.png", optimize=True)


def layout():
    w, h = 1200, 690
    img = Image.new("RGB", (w, h), PAPER)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([30, 30, w - 30, h - 30], 16, outline=MUTED, width=2)
    d.text((56, 48), "MyBook/   (a folder you can see, copy and back up)", font=font(SANS_B, 24), fill=INK)
    items = [
        ("book.json", "the title, settings and the order of the chapters", GOLD),
        ("chapters/", "one Markdown file for each chapter", GOLD),
        ("notes/", "world, timeline, to do, characters, places", GOLD),
        ("images/", "the pictures your chapters use", GOLD),
        ("comments.json", "your comments, kept apart from the text", GOLD),
        ("trash/", "chapters you have removed, until you delete them", MUTED),
        ("backups/", "automatic backups, as zip files", MUTED),
        (".app/", "search, history and settings the app looks after", MUTED),
    ]
    for i, (name, note, colour) in enumerate(items):
        y = 100 + i * 62
        d.rounded_rectangle([70, y, 400, y + 46], 10, fill=(255, 255, 255), outline=colour, width=3)
        d.text((88, y + 9), name, font=font(MONO, 24), fill=INK)
        d.line([(400, y + 23), (450, y + 23)], fill=colour, width=3)
        d.text((466, y + 12), note, font=font(SANS, 22), fill=(70, 66, 80))
    d.text((56, 636), "Gold: the things that are your book.   Grey: looked after by the app.", font=font(SANS, 18), fill=MUTED)
    img.save("images/layout.png", optimize=True)


cover()
modes()
layout()
