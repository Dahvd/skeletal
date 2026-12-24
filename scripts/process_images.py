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

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import extract  # noqa: E402
from pipeline.extract import load  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw_images"
OUT = ROOT / "public" / "images"
PUZZLES = json.loads((ROOT / "src" / "data" / "puzzles.json").read_text())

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


def process(path: Path, spec: dict) -> Image.Image:
    # Shared extraction code lives in scripts/pipeline/extract.py. These hand-tuned specs
    # never auto-brighten unless asked, so the original 7 images come out unchanged.
    _, final = extract.process(extract.load(path), {**spec, "brighten": spec.get("brighten", False)})
    return final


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
