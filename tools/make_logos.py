#!/usr/bin/env python3
"""
아카데미 로고 JPG(흰 배경) → 투명 PNG 변환기.

- 흰 배경을 알파 0 으로, 잉크(어두운 글자 + 빨간 심볼)만 남깁니다.
- 흰 배경과 섞인 가장자리 픽셀은 알파를 되돌려(un-premultiply) 원래 잉크색으로 복원합니다.
- 여백을 잘라내고(logos/*.png) 어두운 영상용 화이트 버전(*-light.png)도 함께 만듭니다.

사용: python3 tools/make_logos.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ATT = ROOT.parent / "attachments/2026-11-30"
OUT = ROOT / "public/logos"

SOURCES = {
    # name: (source jpg)
    "greensum": ATT / "IMG_8104-d2c1a91b89924c0196ece77ff7de47e0.jpg",
    "anisum": ATT / "IMG_4323-e0bc6716bff4419d90b008bdf93edd7b.jpg",
}

NOISE = 14.0  # JPEG 흰 배경 잡음 제거


def luminance(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def to_transparent(im: Image.Image) -> Image.Image:
    rgb = im.convert("RGB")
    px = rgb.load()
    w, h = rgb.size

    # 잉크의 가장 어두운 밝기를 기준점으로 잡아 그 부분을 완전 불투명하게 만든다.
    dark = 255.0
    for y in range(h):
        for x in range(w):
            l = luminance(px[x, y])
            if l < dark:
                dark = l
    dark = max(20.0, min(dark, 120.0))

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    span = max(1.0, 255.0 - dark - NOISE)
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            l = luminance((r, g, b))
            a = (255.0 - l - NOISE) / span
            a = 0.0 if a < 0 else (1.0 if a > 1 else a)
            if a <= 0.002:
                continue
            # 흰 배경과 합성돼 있던 색을 되돌린다.
            inv = 1.0 - a
            cr = (r - inv * 255.0) / a
            cg = (g - inv * 255.0) / a
            cb = (b - inv * 255.0) / a
            op[x, y] = (
                max(0, min(255, round(cr))),
                max(0, min(255, round(cg))),
                max(0, min(255, round(cb))),
                round(a * 255),
            )
    return out


def trim(im: Image.Image, pad: int = 10) -> Image.Image:
    alpha = im.getchannel("A")
    bbox = alpha.point(lambda v: 255 if v > 24 else 0).getbbox()
    if not bbox:
        return im
    left, top, right, bottom = bbox
    left = max(0, left - pad)
    top = max(0, top - pad)
    right = min(im.width, right + pad)
    bottom = min(im.height, bottom + pad)
    return im.crop((left, top, right, bottom))


def to_light(im: Image.Image) -> Image.Image:
    """어두운 영상용: 무채색(글자)은 흰색, 빨간 심볼은 밝은 코랄로."""
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            mx, mn = max(r, g, b), min(r, g, b)
            sat = 0 if mx == 0 else (mx - mn) / mx
            if sat < 0.32:
                px[x, y] = (255, 255, 255, a)
            else:
                # 빨강 계열: 어두운 영상 위에서도 살아 있게 밝힌다.
                k = 255.0 / max(1, mx)
                px[x, y] = (
                    255,
                    max(60, min(255, round(g * k))),
                    max(70, min(255, round(b * k))),
                    a,
                )
    return out


def preview(images, path: Path) -> None:
    """흰 배경 / 짙은 초록 / 검정 위 합성 미리보기."""
    width = max(im.width for im in images.values())
    tiles = []
    for bg in ((255, 255, 255), (11, 18, 14), (34, 34, 34)):
        strip = Image.new("RGBA", (width + 80, sum(im.height + 40 for im in images.values()) + 20), bg + (255,))
        y = 10
        for im in images.values():
            strip.alpha_composite(im, (40, y))
            y += im.height + 40
        tiles.append(strip.convert("RGB"))
    sheet = Image.new("RGB", (tiles[0].width * len(tiles), tiles[0].height), (120, 120, 120))
    for i, t in enumerate(tiles):
        sheet.paste(t, (i * t.width, 0))
    sheet.save(path)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    light = {}
    for name, src in SOURCES.items():
        im = Image.open(src)
        done = trim(to_transparent(im))
        done.save(OUT / f"{name}.png", optimize=True)
        lt = to_light(done)
        lt.save(OUT / f"{name}-light.png", optimize=True)
        light[name] = lt
        print(f"{name}: {im.size} → {done.size} (alpha bbox trimmed)")

    # 배지/카드 미리보기용 흰색 알약 이미지는 CSS/캔버스에서 그리므로 여기선 합성 확인만.
    shots = ROOT / "tools/preview"
    shots.mkdir(parents=True, exist_ok=True)
    preview({n: Image.open(OUT / f"{n}.png") for n in SOURCES}, shots / "logos-on-white-dark.png")
    preview(light, shots / "logos-light-on-white-dark.png")


if __name__ == "__main__":
    main()
