#!/usr/bin/env python3
"""
Turn reviewed picks into game images + a credits manifest.

Effective pick per animal: your choice (choices.json, from the review page) beats the
suggested pick (picks.json). Animals you skipped, or with no pick, are left out.

For each pick it:
  - extracts the skeleton at full resolution -> public/images/<slug>.webp
  - keeps the original in raw_images/chosen/ (local only, not in git)
  - records source, creator, license and the changes made in specimens.manifest.json

    python scripts/apply_picks.py              # all animals with a pick
    python scripts/apply_picks.py --only giraffe,bat
    python scripts/apply_picks.py --auto       # no picks yet: use best automatic score (testing)
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import extract  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CAND = ROOT / "raw_images" / "candidates"
REVIEW = ROOT / "raw_images" / "review"
CHOSEN = ROOT / "raw_images" / "chosen"
OUT = ROOT / "public" / "images"
MANIFEST = ROOT / "specimens.manifest.json"


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def changes_made(spec: dict) -> str:
    parts = ["background removed", "cropped and resized"]
    if spec.get("flip"):
        parts.append("mirrored")
    if spec.get("rotate"):
        parts.append("rotated")
    if spec.get("brighten"):
        parts.append("brightened")
    return ", ".join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="comma-separated slugs")
    ap.add_argument("--auto", action="store_true", help="fall back to best automatic score")
    ap.add_argument("--preview", action="store_true",
                    help="write cutouts to raw_images/review/preview/ only; the game is untouched")
    a = ap.parse_args()
    global OUT, MANIFEST
    if a.preview:
        OUT = REVIEW / "preview"
        MANIFEST = OUT / "manifest.preview.json"

    picks = read_json(REVIEW / "picks.json", {})
    choices = read_json(REVIEW / "choices.json", {})
    manifest = read_json(MANIFEST, {})
    only = set(a.only.split(",")) if a.only else None
    OUT.mkdir(parents=True, exist_ok=True)
    CHOSEN.mkdir(parents=True, exist_ok=True)

    for f in sorted(CAND.glob("*/candidates.json")):
        d = json.loads(f.read_text())
        slug = d["slug"]
        if only and slug not in only:
            continue
        ch, pk = choices.get(slug, {}), picks.get(slug, {})
        if ch.get("skip"):
            print(f"skip   {slug}: skipped in review")
            continue
        pick_id = ch.get("pick") or pk.get("pick")
        if not pick_id and a.auto:
            pick_id = next((c["id"] for c in d["candidates"] if c.get("cutout")), None)
        if not pick_id:
            print(f"skip   {slug}: no pick yet")
            continue
        c = next((x for x in d["candidates"] if x["id"] == pick_id), None)
        if not c:
            print(f"error  {slug}: pick {pick_id} not found")
            continue

        src = f.parent / c["file"]
        img = extract.load(src)
        spec = {**(c.get("spec") or extract.auto_spec(img)), **pk.get("spec", {})}
        _, final = extract.process(img, spec)
        if spec.get("brighten") is None:
            spec["brighten"] = False
        dest = OUT / f"{slug}.webp"
        final.save(dest, "WEBP", quality=90, method=6)
        if not a.preview:
            shutil.copy2(src, CHOSEN / f"{slug}{src.suffix}")

        lic = c["license_info"]
        manifest[slug] = {
            "animal": d["animal"],
            "category": d["category"],
            "image_path": f"/images/{slug}.webp",
            "source_url": c["page_url"],
            "file_title": c["title"],
            "creator": c["creator"],
            "credit": c.get("credit", ""),
            "license": lic["license"],
            "license_url": lic.get("license_url", ""),
            "license_trust": lic.get("trust", "normal"),
            "changes": changes_made(spec),
            "retrieved": d.get("searched", str(date.today())),
            "applied": str(date.today()),
            "pick_reason": pk.get("reason", "your choice" if ch.get("pick") else "automatic"),
            "spec": spec,
        }
        print(f"ok     {slug}: {c['title'][:70]} ({lic['license']}) -> {dest.relative_to(ROOT)} "
              f"{dest.stat().st_size // 1024} KB")

    MANIFEST.write_text(json.dumps(dict(sorted(manifest.items())), indent=2) + "\n")
    print(f"Manifest: {MANIFEST.relative_to(ROOT)} ({len(manifest)} specimens)")
    if a.preview:
        sheet(manifest)


def sheet(manifest: dict) -> None:
    """One contact sheet of every cutout on the dig-pit colour, for a quick look."""
    from PIL import Image, ImageDraw
    slugs = sorted(manifest)
    cols, w, h = 4, 480, 320
    rows = (len(slugs) + cols - 1) // cols
    out = Image.new("RGB", (cols * w, rows * (h + 28)), (30, 24, 19))
    d = ImageDraw.Draw(out)
    for i, slug in enumerate(slugs):
        im = Image.open(OUT / f"{slug}.webp").convert("RGBA")
        im.thumbnail((w - 10, h - 10))
        tile = Image.new("RGB", (w - 10, h - 10), (69, 55, 43))
        tile.paste(im, ((tile.width - im.width) // 2, (tile.height - im.height) // 2), im)
        x, y = (i % cols) * w + 5, (i // cols) * (h + 28) + 5
        out.paste(tile, (x, y))
        d.text((x + 4, y + h - 6), slug, fill=(240, 225, 200))
    out.save(OUT / "sheet.png")
    print(f"Sheet: {(OUT / 'sheet.png').relative_to(ROOT)}")


if __name__ == "__main__":
    main()
