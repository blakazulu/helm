"""Draws the installer's two pictures (round 22, option 1: mockups/round22/1-branded.html).

    python tools/make-installer-art.py

Writes src-tauri/windows/installer-sidebar.bmp (164 x 314, the Welcome and Finish pages) and
src-tauri/windows/installer-header.bmp (150 x 57, the header of the inner pages). NSIS wants 24-bit BMP files.
No version number is drawn, so the pictures never go stale. Needs Pillow and Windows' Segoe UI.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "windows"
ICON = ROOT / "src-tauri" / "icons" / "128x128.png"
FONTS = Path("C:/Windows/Fonts")


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size)


def glass(w: int, h: int) -> Image.Image:
    """The page's dark ground with two soft colour clouds, as in the mockup."""
    img = Image.new("RGB", (w, h), (15, 15, 28))
    layer = Image.new("RGB", (w, h), (15, 15, 28))
    d = ImageDraw.Draw(layer)
    d.ellipse((-w * 0.5, -h * 0.25, w * 0.9, h * 0.35), fill=(46, 46, 120))
    d.ellipse((w * 0.2, h * 0.65, w * 1.5, h * 1.25), fill=(100, 34, 112))
    layer = layer.filter(ImageFilter.GaussianBlur(max(w, h) // 5))
    return Image.blend(img, layer, 0.85)


def rounded_icon(size: int) -> Image.Image:
    ic = Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius=size * 4 * 0.23, fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(ic, (0, 0), mask)
    return out


def wrap(draw: ImageDraw.ImageDraw, text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines, cur = [], ""
    for word in text.split():
        t = (cur + " " + word).strip()
        if draw.textlength(t, font=f) <= width:
            cur = t
        else:
            lines.append(cur)
            cur = word
    return lines + [cur]


def sidebar() -> Image.Image:
    w, h = 164, 314
    img = glass(w, h).convert("RGBA")
    # soft shadow, then the icon
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((18, 34, 82, 98), radius=15, fill=(0, 0, 0, 150))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(7)))
    img.alpha_composite(rounded_icon(64), (16, 24))
    d = ImageDraw.Draw(img)
    d.text((16, 106), "Helm", font=font("segoeuib.ttf", 24), fill=(255, 255, 255))
    small = font("segoeui.ttf", 12)
    y = 142
    for line in wrap(d, "Terminals, files and Claude on one board.", small, w - 32):
        d.text((16, y), line, font=small, fill=(176, 176, 190))
        y += 17
    return img.convert("RGB")


def header() -> Image.Image:
    w, h = 150, 57
    img = Image.new("RGB", (w, h), (255, 255, 255))
    ic = rounded_icon(38)
    img.paste(ic, (w - 38 - 10, (h - 38) // 2), ic)
    return img


if __name__ == "__main__":
    sidebar().save(OUT / "installer-sidebar.bmp", "BMP")
    header().save(OUT / "installer-header.bmp", "BMP")
    print("wrote", OUT / "installer-sidebar.bmp", OUT / "installer-header.bmp")
