#!/usr/bin/env python3
"""
Trade Frontier — Studio Android Launcher, AMOLED Splash & Web Tab Icon Generator

Generates all Android adaptive/legacy launcher icons, AMOLED dark-void (#121617)
splash screens, and Web/PWA browser tab favicons from the curated 1024x1024
painterly 3D isometric Trade Frontier master artwork in `tools/assets/`:
  - `tools/assets/icon_master_adaptive.png` (diorama framed inside 62% adaptive safe zone)
  - `tools/assets/icon_master_badge.png` (tightly framed diorama for favicons & badges)

Outputs:
  Android:
    - android/app/src/main/res/mipmap-{mdpi..xxxhdpi}/ic_launcher_foreground.png
    - android/app/src/main/res/mipmap-{mdpi..xxxhdpi}/ic_launcher_background.png
    - android/app/src/main/res/mipmap-{mdpi..xxxhdpi}/ic_launcher.png (squircle)
    - android/app/src/main/res/mipmap-{mdpi..xxxhdpi}/ic_launcher_round.png (circle)
    - android/app/src/main/res/drawable*/splash.png (AMOLED #121617 + emblem)
  Web / Browser Tab / PWA:
    - public/favicon.ico (multi-size 16, 32, 48)
    - public/favicon-16x16.png
    - public/favicon-32x32.png
    - public/apple-touch-icon.png (180x180 full-bleed)
    - public/icon-192.png (192x192 full-bleed)
    - public/icon-512.png (512x512 full-bleed)
    - public/icon-maskable-512.png (512x512 adaptive safe-zone)
"""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "tools" / "assets"
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"
PUBLIC_DIR = ROOT / "public"

MASTER_ADAPTIVE = ASSETS_DIR / "icon_master_adaptive.png"
MASTER_BADGE = ASSETS_DIR / "icon_master_badge.png"

S = 1024
VOID_BG = (18, 22, 23, 255)


def crop_zoom_centered(
    img: Image.Image,
    zoom: float,
    center_x: float = 0.5,
    center_y: float = 0.5,
    out_size: int = S,
) -> Image.Image:
    """Zoom into `img` smoothly around `(center_x, center_y)` without distorting aspect."""
    w, h = img.size
    crop_w = w / zoom
    crop_h = h / zoom
    left = max(0.0, min(w - crop_w, center_x * w - crop_w * 0.5))
    top = max(0.0, min(h - crop_h, center_y * h - crop_h * 0.5))
    cropped = img.crop((left, top, left + crop_w, top + crop_h))
    return cropped.resize((out_size, out_size), Image.Resampling.LANCZOS)


def sample_sky_background(adaptive_img: Image.Image) -> Image.Image:
    """Create a seamless cerulean-to-golden-mint sky backdrop matching the master edges."""
    w, h = adaptive_img.size
    rgb = adaptive_img.convert("RGB")
    strip_w = max(16, int(w * 0.08))
    left_strip = rgb.crop((0, 0, strip_w, h))
    right_strip = rgb.crop((w - strip_w, 0, w, h))

    bg = Image.new("RGB", (S, S))
    px = bg.load()
    l_px = left_strip.load()
    r_px = right_strip.load()

    for y in range(S):
        sy = min(h - 1, int(y * h / S))
        r_sum = g_sum = b_sum = 0
        count = 0
        for x in range(strip_w):
            lr, lg, lb = l_px[x, sy]
            rr, rg, rb = r_px[x, sy]
            r_sum += lr + rr
            g_sum += lg + rg
            b_sum += lb + rb
            count += 2
        row_col = (r_sum // count, g_sum // count, b_sum // count)
        for x in range(S):
            px[x, y] = row_col

    return bg.filter(ImageFilter.GaussianBlur(radius=14)).convert("RGBA")


def build_adaptive_foreground(adaptive_img: Image.Image) -> Image.Image:
    """
    Frame the full-bleed painterly diorama snugly inside Android's 66dp/108dp safe zone.
    Slight 1.07x zoom centered at (0.50, 0.52) makes the Town Hall & island feel bold
    on home screens while keeping pennant, oaks, wheat, pond, and cliff inside the circle.
    """
    return crop_zoom_centered(adaptive_img, zoom=1.07, center_x=0.50, center_y=0.52, out_size=S)


def make_squircle_badge(
    badge_img: Image.Image,
    *,
    zoom: float = 1.04,
    pad_frac: float = 0.04,
    radius_frac: float = 0.22,
    border_alpha: int = 90,
) -> Image.Image:
    """Rounded-square badge with subtle crisp rim for legacy Android icons & splash."""
    framed = crop_zoom_centered(badge_img, zoom=zoom, center_x=0.50, center_y=0.50, out_size=S)
    pad = int(S * pad_frac)
    radius = int((S - pad * 2) * radius_frac)

    # Anti-aliased 2x mask for crisp rounded corners
    mask_hi = Image.new("L", (S * 2, S * 2), 0)
    md = ImageDraw.Draw(mask_hi)
    md.rounded_rectangle(
        [pad * 2, pad * 2, (S - pad) * 2, (S - pad) * 2],
        radius=radius * 2,
        fill=255,
    )
    mask = mask_hi.resize((S, S), Image.Resampling.LANCZOS)

    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(framed, (0, 0), mask)

    if border_alpha > 0:
        rim_hi = Image.new("RGBA", (S * 2, S * 2), (0, 0, 0, 0))
        rd = ImageDraw.Draw(rim_hi)
        rd.rounded_rectangle(
            [pad * 2 + 4, pad * 2 + 4, (S - pad) * 2 - 4, (S - pad) * 2 - 4],
            radius=max(1, radius * 2 - 4),
            outline=(255, 245, 220, border_alpha),
            width=10,
        )
        out.alpha_composite(rim_hi.resize((S, S), Image.Resampling.LANCZOS))

    return out


def make_round_badge(badge_img: Image.Image, *, zoom: float = 1.0) -> Image.Image:
    """Circular badge for Android legacy `ic_launcher_round.png`."""
    framed = crop_zoom_centered(badge_img, zoom=zoom, center_x=0.50, center_y=0.50, out_size=S)
    pad = int(S * 0.04)

    mask_hi = Image.new("L", (S * 2, S * 2), 0)
    md = ImageDraw.Draw(mask_hi)
    md.ellipse([pad * 2, pad * 2, (S - pad) * 2, (S - pad) * 2], fill=255)
    mask = mask_hi.resize((S, S), Image.Resampling.LANCZOS)

    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(framed, (0, 0), mask)
    return out


def make_favicon_size(badge_img: Image.Image, size: int) -> Image.Image:
    """
    Create a vivid, crisp rounded-square browser tab favicon that reads cleanly on
    both dark and light Chrome/Safari/Edge tab bars down to 16x16.
    """
    # Tighter crop & slight contrast/color pop for tiny 16px/32px tab icons
    zoom = 1.12 if size <= 32 else 1.07
    framed = crop_zoom_centered(badge_img, zoom=zoom, center_x=0.50, center_y=0.50, out_size=512)
    framed = ImageEnhance.Color(framed).enhance(1.10)
    framed = ImageEnhance.Contrast(framed).enhance(1.06)

    # Rounded square corners (0px outer pad so full 16x16 / 32x32 tab slot is utilized!)
    mask_hi = Image.new("L", (1024, 1024), 0)
    md = ImageDraw.Draw(mask_hi)
    md.rounded_rectangle([0, 0, 1023, 1023], radius=220, fill=255)
    mask = mask_hi.resize((512, 512), Image.Resampling.LANCZOS)

    shaped = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    shaped.paste(framed, (0, 0), mask)

    down = shaped.resize((size, size), Image.Resampling.LANCZOS)
    if size <= 48:
        # Subtle unsharp mask on RGB only (preserving smooth alpha corners)
        r, g, b, a = down.split()
        rgb = Image.merge("RGB", (r, g, b)).filter(
            ImageFilter.UnsharpMask(radius=0.8, percent=95, threshold=2)
        )
        r2, g2, b2 = rgb.split()
        down = Image.merge("RGBA", (r2, g2, b2, a))
    return down


def render_splash(width: int, height: int, emblem: Image.Image) -> Image.Image:
    """Dark void (#121617) AMOLED splash with centered Trade Frontier emblem & soft glow."""
    img = Image.new("RGBA", (width, height), VOID_BG)
    short_side = min(width, height)
    emblem_size = max(128, int(short_side * 0.42))
    resized = emblem.resize((emblem_size, emblem_size), Image.Resampling.LANCZOS)

    # Subtle warm ambient drop shadow behind the squircle emblem
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    cx, cy = width // 2, height // 2
    rad = int(emblem_size * 0.52)
    sd.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(8, 12, 13, 165))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=max(10, emblem_size // 12)))
    img.alpha_composite(shadow)

    x = (width - emblem_size) // 2
    y = (height - emblem_size) // 2
    img.alpha_composite(resized, (x, y))
    return img.convert("RGB")


def main() -> None:
    if not MASTER_ADAPTIVE.exists() or not MASTER_BADGE.exists():
        raise FileNotFoundError(
            f"Missing master icon PNGs in {ASSETS_DIR}. Expected "
            f"{MASTER_ADAPTIVE.name} and {MASTER_BADGE.name}."
        )

    print("Loading Trade Frontier master painterly icon artwork...")
    master_adaptive = Image.open(MASTER_ADAPTIVE).convert("RGBA")
    master_badge = Image.open(MASTER_BADGE).convert("RGBA")

    bg = sample_sky_background(master_adaptive)
    fg = build_adaptive_foreground(master_adaptive)
    legacy_sq = make_squircle_badge(master_badge, zoom=1.04, pad_frac=0.04, border_alpha=75)
    legacy_rd = make_round_badge(master_badge, zoom=1.00)
    splash_emblem = make_squircle_badge(master_badge, zoom=1.03, pad_frac=0.02, border_alpha=110)

    # 1. Android adaptive foreground & background densities (108dp base)
    adaptive_densities = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }
    legacy_densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }

    for folder, px in adaptive_densities.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        fg.resize((px, px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_foreground.png", optimize=True
        )
        bg.resize((px, px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_background.png", optimize=True
        )

    for folder, px in legacy_densities.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        legacy_sq.resize((px, px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher.png", optimize=True
        )
        legacy_rd.resize((px, px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_round.png", optimize=True
        )

    # 2. Android AMOLED #121617 splash screens
    splash_specs = {
        "drawable": (480, 320),
        "drawable-land-mdpi": (480, 320),
        "drawable-land-hdpi": (800, 480),
        "drawable-land-xhdpi": (1280, 720),
        "drawable-land-xxhdpi": (1600, 960),
        "drawable-land-xxxhdpi": (1920, 1280),
        "drawable-port-mdpi": (320, 480),
        "drawable-port-hdpi": (480, 800),
        "drawable-port-xhdpi": (720, 1280),
        "drawable-port-xxhdpi": (960, 1600),
        "drawable-port-xxxhdpi": (1280, 1920),
    }
    for folder, (w, h) in splash_specs.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        render_splash(w, h, splash_emblem).save(d / "splash.png", optimize=True)

    # 3. Web Browser Tab & PWA Icons in `public/`
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    fav16 = make_favicon_size(master_badge, 16)
    fav32 = make_favicon_size(master_badge, 32)
    fav48 = make_favicon_size(master_badge, 48)
    fav16.save(PUBLIC_DIR / "favicon-16x16.png", optimize=True)
    fav32.save(PUBLIC_DIR / "favicon-32x32.png", optimize=True)
    fav48.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        append_images=[fav32, fav16],
        sizes=[(48, 48), (32, 32), (16, 16)],
    )

    # Full-bleed opaque icons for Apple touch & PWA manifest (platforms apply their own mask)
    full_badge = crop_zoom_centered(master_badge, zoom=1.04, center_x=0.50, center_y=0.50, out_size=S).convert("RGB")
    full_badge.resize((180, 180), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "apple-touch-icon.png", optimize=True
    )
    full_badge.resize((192, 192), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-192.png", optimize=True
    )
    full_badge.resize((512, 512), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-512.png", optimize=True
    )
    fg.convert("RGB").resize((512, 512), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-maskable-512.png", optimize=True
    )

    print("All Trade Frontier Android launcher, splash, and Web tab/PWA icons generated cleanly!")


if __name__ == "__main__":
    main()
