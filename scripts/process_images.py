#!/usr/bin/env python3
"""
One-off: turn raw specimen images in raw_images/ into centered, transparent,
right-facing 1200x800 PNGs in public/images/, plus raw_images/preview_sheet.png.

Usage (needs Pillow, numpy, scipy; rembg for the 'rembg' method; cairosvg for .svg):
    python scripts/process_images.py

Per-file settings live in SPECS below. Each spec is matched by a case-insensitive
substring of the raw filename and names the output file from puzzles.json.
"""
from __future__ import annotations

import io
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw_images"
OUT = ROOT / "public" / "images"
PUZZLES = json.loads((ROOT / "src" / "data" / "puzzles.json").read_text())

CANVAS = (1200, 800)
FIT = (1040, 680)

# method:
#   'threshold' - light bones on a dark background: alpha from brightness.
#   'rembg'     - AI background removal for busy/light backgrounds (model: rembg model name).
# keep_largest: keep only the biggest connected blob (drops lamps, rods, neighbours).
# crop:   (left, top, right, bottom) as fractions of the source, applied first.
# flip:   mirror horizontally so the animal faces right.
# rotate: degrees counter-clockwise (PIL convention), applied after flip.
# lo/hi:  brightness ramp for 'threshold' (alpha 0 at lo, 255 at hi).
# min_area: drop specks smaller than this many pixels (source resolution).
# drop_lines: drop long, thin horizontal blobs (ruled lines in old photo plates).
# brighten: lift dark specimens so they read against the game's dark pit.
SPECS = [
    dict(match="pallid_bat", out="bat.png", method="threshold",
         crop=(0.0, 0.0, 1.0, 0.72), lo=95, hi=150, min_area=60),
    dict(match="penguin", out="penguin.png", method="rembg",
         model="birefnet-general-lite", min_area=200),
    dict(match="frog_skeleton", out="frog.png", method="threshold",
         lo=110, hi=170, min_area=150, rotate=-90),
    dict(match="turtle", out="turtle.png", method="rembg",
         model="birefnet-general-lite", keep_largest=True, flip=True, min_area=400, brighten=True),
    dict(match="carnegie", out="flamingo.png", method="threshold",
         crop=(0.03, 0.02, 0.97, 0.985), lo=70, hi=135, min_area=120, flip=True),
    dict(match="giraffe", out="giraffe.png", method="threshold",
         lo=55, hi=110, min_area=40, flip=True),
    dict(match="platypus", out="platypus.png", method="threshold",
         crop=(0.03, 0.05, 0.97, 0.95), lo=105, hi=165, min_area=120, flip=True, drop_lines=True),
]


# ---------------------------------------------------------------- loading

def strip_svg_text(svg_bytes: bytes) -> bytes:
    """Remove <text>/<tspan> (any namespace) so labels never become 'bone' pixels."""
    root = ET.fromstring(svg_bytes)
    for parent in root.iter():
        for child in list(parent):
            tag = child.tag.rsplit("}", 1)[-1]
            if tag in ("text", "tspan"):
                parent.remove(child)
    return ET.tostring(root)


def load(path: Path) -> Image.Image:
    if path.suffix.lower() == ".svg":
        try:
            import cairosvg
        except ImportError:
            sys.exit("cairosvg is needed for .svg inputs: pip install cairosvg")
        png = cairosvg.svg2png(bytestring=strip_svg_text(path.read_bytes()), output_width=2400)
        return Image.open(io.BytesIO(png)).convert("RGBA")
    return Image.open(path).convert("RGBA")


# ---------------------------------------------------------------- masks

def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def clean_components(mask: np.ndarray, min_area: int, drop_edge: bool = True,
                     drop_lines: bool = False) -> np.ndarray:
    """Keep connected blobs that are big enough and (optionally) don't touch the border."""
    labels, n = ndimage.label(mask, structure=np.ones((3, 3)))
    if n == 0:
        return mask
    areas = ndimage.sum(mask, labels, index=np.arange(1, n + 1))
    keep = areas >= min_area
    if drop_edge:
        edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
        edge = edge[edge > 0]
        keep[edge - 1] = False
    if drop_lines:
        for i, sl in enumerate(ndimage.find_objects(labels)):
            h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            if w > 0.08 * mask.shape[1] and h < max(14, w / 30):
                keep[i] = False
    return keep[labels - 1] & (labels > 0)


def threshold_alpha(img: Image.Image, spec: dict) -> Image.Image:
    arr = np.asarray(img).astype(np.float32)
    lum = luminance(arr[..., :3])
    lo, hi = spec["lo"], spec["hi"]
    soft = np.clip((lum - lo) / (hi - lo), 0, 1)
    core = clean_components(lum >= (lo + hi) / 2, spec["min_area"],
                            drop_lines=spec.get("drop_lines", False))
    # Let the soft ramp extend 2px past the solid core for anti-aliased edges.
    near = ndimage.binary_dilation(core, iterations=2)
    alpha = soft * near
    alpha[alpha < 0.04] = 0
    out = arr.copy()
    out[..., 3] = alpha * 255
    return Image.fromarray(out.astype(np.uint8), "RGBA")


_sessions: dict = {}


def keep_largest_blob(mask: np.ndarray, bridge: int = 6) -> np.ndarray:
    """Largest blob, after bridging small gaps so a skeleton's loose bones stay together."""
    labels, n = ndimage.label(ndimage.binary_dilation(mask, iterations=bridge))
    if n <= 1:
        return mask
    areas = ndimage.sum(mask, labels, index=np.arange(1, n + 1))
    return mask & (labels == (np.argmax(areas) + 1))


def rembg_alpha(img: Image.Image, spec: dict) -> Image.Image:
    from rembg import new_session, remove
    model = spec.get("model", "birefnet-general-lite")
    if model not in _sessions:
        _sessions[model] = new_session(model)
    cut = remove(img.convert("RGB"), session=_sessions[model])
    arr = np.asarray(cut).astype(np.float32)
    solid = arr[..., 3] > 128
    keep = clean_components(solid, spec["min_area"], drop_edge=False)
    if spec.get("keep_largest"):
        keep = keep_largest_blob(keep)
    near = ndimage.binary_dilation(keep, iterations=2)
    arr[..., 3] *= near
    arr[..., 3][arr[..., 3] < 10] = 0
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


# ---------------------------------------------------------------- layout

def brighten(img: Image.Image) -> Image.Image:
    """Stretch the opaque pixels' brightness, lift shadows, and warm toward bone colour."""
    arr = np.asarray(img).astype(np.float32)
    rgb, a = arr[..., :3], arr[..., 3]
    lum = luminance(rgb)
    vis = a > 128
    lo, hi = np.percentile(lum[vis], [2, 98])
    t = np.clip((lum - lo) / max(hi - lo, 1), 0, 1) ** 0.6  # 0..1, shadows lifted
    shade = (60 + 175 * t)[..., None]                      # target brightness 60..235
    bone = np.array([1.0, 0.94, 0.82])                     # warm bone tint
    chroma = rgb / np.maximum(lum[..., None], 1)            # keep a little original colour
    out = shade * (0.75 * bone + 0.25 * np.clip(chroma, 0, 1.5))
    arr[..., :3] = np.clip(out, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def fit_on_canvas(img: Image.Image) -> Image.Image:
    bbox = img.getchannel("A").getbbox()
    if not bbox:
        raise ValueError("no opaque pixels left after background removal")
    img = img.crop(bbox)
    scale = min(FIT[0] / img.width, FIT[1] / img.height)
    size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
    # Resize in premultiplied alpha so edges don't pick up dark/light halos.
    img = img.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    canvas = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
    canvas.paste(img, ((CANVAS[0] - size[0]) // 2, (CANVAS[1] - size[1]) // 2), img)
    return canvas


def drop_dark_specks(img: Image.Image, max_area: int = 1500, max_lum: float = 90) -> Image.Image:
    """For light-bone-on-dark sources: remove small, dark leftover fragments (board edges,
    screw glints). They would otherwise count as 'bone' and attract reveal pockets."""
    arr = np.asarray(img).copy()
    a = arr[..., 3]
    labels, n = ndimage.label(a > 0, structure=np.ones((3, 3)))
    if n == 0:
        return img
    idx = np.arange(1, n + 1)
    area = ndimage.sum(np.ones_like(a), labels, idx)
    lum = ndimage.mean(luminance(arr[..., :3].astype(np.float32)), labels, idx)
    bad = (area < max_area) & (lum < max_lum)
    arr[..., 3][bad[labels - 1] & (labels > 0)] = 0
    return Image.fromarray(arr, "RGBA")


def process(path: Path, spec: dict) -> Image.Image:
    img = load(path)
    if "crop" in spec:
        l, t, r, b = spec["crop"]
        img = img.crop((round(l * img.width), round(t * img.height),
                        round(r * img.width), round(b * img.height)))
    if path.suffix.lower() != ".svg":
        img = threshold_alpha(img, spec) if spec["method"] == "threshold" else rembg_alpha(img, spec)
    if spec.get("brighten"):
        img = brighten(img)
    if spec.get("flip"):
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    if spec.get("rotate"):
        img = img.rotate(spec["rotate"], expand=True, resample=Image.BICUBIC)
    out = fit_on_canvas(img)
    if spec["method"] == "threshold":
        out = drop_dark_specks(out)
    return out


# ---------------------------------------------------------------- preview

def checker(size, sq=20):
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w]
    c = (((xx // sq) + (yy // sq)) % 2).astype(np.uint8)
    arr = np.where(c[..., None] == 1, 205, 160).astype(np.uint8).repeat(3, -1)
    return Image.fromarray(arr, "RGB")


def preview_sheet(rows):
    cell = (450, 300)
    pad, label_h = 12, 26
    cols = 3
    W = pad + cols * (cell[0] + pad)
    H = pad + len(rows) * (cell[1] + label_h + pad)
    sheet = Image.new("RGB", (W, H), (24, 20, 17))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 16)
    except OSError:
        font = ImageFont.load_default()
    for r, (name, raw, out, box) in enumerate(rows):
        y = pad + r * (cell[1] + label_h + pad)
        draw.text((pad, y), f"{name}   (raw | checkerboard | dark pit + red avoid_box_layer_1)",
                  fill=(236, 227, 207), font=font)
        y += label_h
        thumb = raw.convert("RGB")
        thumb.thumbnail(cell)
        sheet.paste(thumb, (pad + (cell[0] - thumb.width) // 2, y + (cell[1] - thumb.height) // 2))
        small = out.resize(cell, Image.LANCZOS)
        chk = checker(cell)
        chk.paste(small, (0, 0), small)
        sheet.paste(chk, (pad + cell[0] + pad, y))
        dark = Image.new("RGB", cell, (36, 28, 22))
        dark.paste(small, (0, 0), small)
        if box:
            bx, by, bw, bh = box
            ImageDraw.Draw(dark).rectangle(
                [bx * cell[0], by * cell[1], (bx + bw) * cell[0], (by + bh) * cell[1]],
                outline=(230, 60, 50), width=2)
        sheet.paste(dark, (pad + 2 * (cell[0] + pad), y))
    return sheet


# ---------------------------------------------------------------- main

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    by_out = {Path(p["image_path"]).name: p for p in PUZZLES}
    files = sorted(f for f in RAW.iterdir()
                   if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".svg", ".webp")
                   and f.name != "preview_sheet.png")
    rows, done = [], set()
    for f in files:
        spec = next((s for s in SPECS if s["match"] in f.name.lower()), None)
        if spec is None:
            print(f"SKIP  {f.name}: no spec matches (add one to SPECS)")
            continue
        out = process(f, spec)
        dest = OUT / spec["out"]
        out.save(dest, optimize=True)
        done.add(spec["out"])
        alpha = np.asarray(out.getchannel("A"))
        print(f"OK    {f.name[:60]:<60} -> public/images/{spec['out']}  "
              f"({(alpha > 0).mean() * 100:.1f}% opaque)")
        puzzle = by_out.get(spec["out"])
        box = None
        if puzzle and puzzle.get("avoid_box_layer_1"):
            box = tuple(float(v) for v in puzzle["avoid_box_layer_1"].split(","))
        rows.append((spec["out"], Image.open(f) if f.suffix.lower() != ".svg" else load(f), out, box))
    missing = sorted(set(by_out) - done)
    if missing:
        print("MISSING (placeholder will be used):", ", ".join(missing))
    if rows:
        preview_sheet(rows).save(RAW / "preview_sheet.png")
        print("Preview: raw_images/preview_sheet.png")


if __name__ == "__main__":
    main()
