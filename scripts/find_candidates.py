#!/usr/bin/env python3
"""
Find, vet, download and test-extract skeleton photos for animals in the catalog.

For each animal it searches Wikimedia Commons (skeleton categories + file search), drops
anything with a disallowed or disputed license, downloads the most promising candidates,
runs a test cutout on the best few and scores them. Results land in
raw_images/candidates/<slug>/candidates.json for the review page.

Usage:
    python scripts/find_candidates.py --animals "Giraffe,Bat"
    python scripts/find_candidates.py --list scripts/lists/test20.txt
    python scripts/find_candidates.py --all            # whole modern catalog
Options: --refresh (redo animals already searched), --download N, --cutouts N
"""
from __future__ import annotations

import argparse
import json
import re
from urllib.parse import unquote
import sys
import time
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import commons, extract  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"
CAND = ROOT / "raw_images" / "candidates"

MIMES = {"image/jpeg", "image/png", "image/tiff", "image/webp"}
MIN_LONG_SIDE = 1000
SKIP_WORDS_MODERN = ("fossil", "x-ray", "xray", "radiograph", "ct scan", "ct-scan", "3d model",
                     "3d print", "render", "cladogram", "life restoration")
# Title words meaning "only part of the animal" (English, Dutch, German, French, Spanish).
PART_WORDS = re.compile(
    r"\b(skulls?|crania|cranium|heads?|jaws?|mandibles?|teeth|tooth|wings?|feet|foot|hands?|paws?|"
    r"legs?|limbs?|pelvis|vertebrae?|ribs?|claws?|bones of|disarticulated|partial|fragments?|"
    r"schedels?|kop|koppen|dierenkoppen|schädel|kopf|crâne|crane|cabeza|cráneo|craneo)\b")
VIEW_WORDS = re.compile(r"\b(gen|reg|ven|dor|lat|dorsal|ventral|lateral|frontal|anterior|posterior|"
                        r"left|right|front|back|side|view|detail|close[- ]?up)\b")
# Drawings, engravings and book plates: allowed only when no real photo works.
DRAWING_WORDS = re.compile(
    r"\b(engravings?|illustrations?|drawings?|lithographs?|etchings?|woodcuts?|prints?|plates?|pl|fig|"
    r"figure|book images|scanned|popular science monthly|psm v\d+|natural history mammalia|"
    r"description de l|dierskeletten|tekening|gravure|zeichnung|kupferstich|serietitel)\b")
PER_SOURCE = 2  # at most this many candidates from one photographer/collection, if variety allows
TRUSTED_HINTS = ("museum", "smithsonian", "university", "natural history", "biodiversity heritage",
                 "internet archive book images", "national", "institut", "zoolog")


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def load_catalog(category: str) -> list[dict]:
    rows = json.loads((DATA / "puzzles.json").read_text()) + json.loads((DATA / "decoys.json").read_text())
    seen, out = set(), []
    for r in rows:
        if r.get("category") != category or r["common_name"] in seen:
            continue
        seen.add(r["common_name"])
        out.append(r)
    return out


def name_terms(animal: dict) -> list[str]:
    terms = [animal["common_name"], animal.get("scientific_name", "")] + animal.get("aliases", [])
    return [t.lower() for t in terms if t and len(t) >= 3]


# ---------------------------------------------------------------- gather + vet

def gather_titles(animal: dict, cap: int = 160) -> list[str]:
    common, sci = animal["common_name"], animal.get("scientific_name", "")
    terms = name_terms(animal)
    titles: list[str] = []

    def add(ts):
        for t in ts:
            if t not in titles:
                titles.append(t)

    # Commons skeleton categories, e.g. "Giraffa camelopardalis skeletal mounts".
    cats = set()
    for q in filter(None, [f"{sci} skeleton" if sci else None, f"{common} skeleton"]):
        for c in commons.search_categories(q):
            lc = c.lower()
            if ("skelet" in lc or "osteolog" in lc) and any(t in lc for t in terms):
                cats.add(c)
    for c in sorted(cats):
        add(commons.category_members(c, "file", limit=100))
        for sub in commons.category_members(c, "subcat", limit=20):
            if "skelet" in sub.lower():
                add(commons.category_members(sub, "file", limit=60))
    # Plain file search as a fallback for animals without tidy categories.
    add(commons.search_files(f'"{common}" skeleton', limit=40))
    add(commons.search_files(f"{common} skeleton", limit=40))  # looser: catches "Kangaroo Skeleton (2949…)"
    if sci and " " in sci:
        add(commons.search_files(f'"{sci}" skeleton', limit=30))
    # Specific names ("pallid bat") find photos filed under Latin family categories.
    for alias in [a for a in animal.get("aliases", []) if " " in a][:3]:
        add(commons.search_files(f'"{alias}" skeleton', limit=15))
    return titles[:cap]


def current_title(animal: dict) -> str | None:
    """The Commons file the game uses now, so it is always a contender."""
    m = re.search(r"commons\.wikimedia\.org/wiki/(File:[^?#]+)", animal.get("source_url") or "")
    return unquote(m.group(1)).replace("_", " ") if m else None


def vet(info: dict, animal: dict, category: str) -> str | None:
    """Reason to reject, or None if the file is usable."""
    if info["mime"] not in MIMES:
        return f"not a photo/scan ({info['mime']})"
    if max(info["width"] or 0, info["height"] or 0) < MIN_LONG_SIDE:
        return f"too small ({info['width']}x{info['height']})"
    trouble = commons.has_trouble(info)
    if trouble:
        return trouble
    lic = info["license_info"]
    if not lic["ok"]:
        return lic["reason"]
    text = " ".join([info["title"], info["description"], " ".join(info["categories"])]).lower()
    if not any(t in text for t in name_terms(animal)):
        return "doesn't mention this animal"
    if "skelet" not in text and "osteolog" not in text:
        return "doesn't look like a skeleton"
    title = info["title"].lower()
    if category == "modern":
        hit = next((w for w in SKIP_WORDS_MODERN if w in text), None)
        if hit:
            return f"looks like '{hit}', not a modern skeleton photo"
    m = PART_WORDS.search(title)
    if m:
        return f"only part of the skeleton ('{m.group(0)}')"
    return None


def looks_drawn(info: dict) -> bool:
    text = " ".join([info["title"], " ".join(info["categories"])]).lower()
    return bool(DRAWING_WORDS.search(text))


def dedupe_key(info: dict) -> str:
    """Same picture in another format, or the same specimen from another angle, share a key."""
    t = info["title"].lower().removeprefix("file:")
    t = re.sub(r"\.(jpe?g|png|tiff?|webp)$", "", t)
    spec_id = re.search(r"\b[a-z]{2,}\.[a-z]{2,}\.\d+\b", t)  # museum catalog numbers like rmnh.mam.35284
    if spec_id:
        return spec_id.group(0)
    t = re.sub(r"\(\d{6,}\)", "", t)  # Flickr ids
    t = VIEW_WORDS.sub("", t)
    return re.sub(r"[^a-z]+", "", t)


def source_key(info: dict) -> str:
    who = re.sub(r"[^a-z]+", " ", (info["creator"] or info["credit"] or "?").lower()).strip()
    return who[:40]


def diverse(ranked: list[dict], n: int) -> list[dict]:
    """Best-first, skipping duplicates, at most PER_SOURCE per source until we run short."""
    seen, picked, spill, per = set(), [], [], {}
    for info in ranked:
        k = (source_key(info), dedupe_key(info))  # same name from different people = different photos
        if k in seen:
            continue
        seen.add(k)
        src = source_key(info)
        if per.get(src, 0) < PER_SOURCE:
            per[src] = per.get(src, 0) + 1
            picked.append(info)
        else:
            spill.append(info)
    return (picked + spill)[:n]


def meta_rank(info: dict) -> float:
    """Cheap ranking before downloading anything."""
    title = info["title"].lower()
    lic = info["license_info"]
    who = (info["creator"] + " " + info["credit"]).lower()
    s = 0.0
    s += 2.0 if "skelet" in title else 0.0
    s += 1.0 if lic["license"] in ("CC0",) or "public domain" in lic["license"].lower() else 0.4
    s -= 0.6 if lic["trust"] == "low" else 0.0
    s += 0.6 if any(h in who for h in TRUSTED_HINTS) else 0.0
    s += min(max(info["width"], info["height"]) / 3000, 1.0)
    s -= 3.0 if looks_drawn(info) else 0.0
    return s


# ---------------------------------------------------------------- score downloaded files

def preview(img: Image.Image, dest: Path, size=(420, 420), bg=None) -> None:
    im = img.copy()
    im.thumbnail(size)
    if bg is not None:
        base = Image.new("RGB", im.size, bg)
        base.paste(im, (0, 0), im if im.mode == "RGBA" else None)
        im = base
    im.convert("RGB").save(dest, quality=82)


def score(border: dict, m: dict | None, info: dict) -> float:
    """0..1: how cleanly it cuts out. Real photos beat drawings: a drawing is capped at 0.5."""
    plain = 1 - min(border["spread"] / 120, 1)
    s = 0.15 * plain + 0.1 * min(max(info["width"], info["height"]) / 2500, 1)
    if m:
        s += 0.35 * m["largest_share"]
        s += 0.25 * (1 - min(m["touches_edge"] * 20, 1))
        s += 0.15 * min(m["bbox_fill"] / 0.35, 1)
    if info.get("drawing"):
        s *= 0.5
    return round(s, 3)


def process_animal(animal: dict, category: str, n_download: int, n_cutouts: int) -> dict:
    slug = slugify(animal["common_name"])
    folder = CAND / slug
    folder.mkdir(parents=True, exist_ok=True)

    titles = gather_titles(animal)
    now = current_title(animal)
    if now:
        titles = [now] + [t for t in titles if t != now]
    infos = commons.file_info(titles)
    good, rejected = [], []
    for info in infos:
        why = vet(info, animal, category)
        if why and why.startswith("too small") and info["title"] == now:
            why = None  # already in the game: always worth comparing against
        (rejected.append({"title": info["title"], "page_url": info["page_url"], "reason": why})
         if why else good.append(info))
    good.sort(key=lambda i: (i["title"] == now, meta_rank(i)), reverse=True)

    cands = []
    for i, info in enumerate(diverse(good, n_download), start=1):
        cid = f"c{i:02d}"
        ext = ".png" if info["mime"] == "image/png" else ".jpg"
        raw_path = folder / f"{cid}{ext}"
        if not raw_path.exists():
            try:
                commons.download(info["thumb_url"], raw_path)
            except Exception as e:  # noqa: BLE001 - one bad file shouldn't sink the animal
                rejected.append({"title": info["title"], "page_url": info["page_url"],
                                 "reason": f"download failed ({e})"})
                continue
        img = extract.load(raw_path)
        b = extract.border_stats(img)
        preview(img, folder / f"{cid}_raw.jpg")
        cands.append({"id": cid, "file": raw_path.name, "border": b, **info, "drawing": looks_drawn(info),
                      "in_game": info["title"] == now,
                      "pre_score": score(b, None, info)})

    # Test cutouts on the most promising few.
    cands.sort(key=lambda c: c["pre_score"], reverse=True)
    for c in cands[:n_cutouts]:
        img = extract.load(folder / c["file"])
        spec = extract.auto_spec(img)
        try:
            cut, final = extract.process(img, spec)
            m = extract.cutout_metrics(cut)
            preview(final, folder / f"{c['id']}_cut.jpg", size=(600, 400), bg=(46, 36, 28))
            c.update(spec=spec, metrics=m, score=score(c["border"], m, c), cutout=f"{c['id']}_cut.jpg")
        except Exception as e:  # noqa: BLE001 - keep going; record why
            c.update(spec=spec, error=str(e), score=0)
    for c in cands:
        c.setdefault("score", round(c["pre_score"] * 0.6, 3))
    cands.sort(key=lambda c: c["score"], reverse=True)

    result = {
        "animal": animal["common_name"],
        "scientific_name": animal.get("scientific_name"),
        "category": category,
        "slug": slug,
        "searched": str(date.today()),
        "found": len(infos),
        "candidates": cands,
        "rejected": rejected[:80],
    }
    (folder / "candidates.json").write_text(json.dumps(result, indent=2))
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--animals", help="comma-separated common names")
    ap.add_argument("--list", help="file with one common name per line")
    ap.add_argument("--all", action="store_true", help="every animal in the catalog")
    ap.add_argument("--category", default="modern")
    ap.add_argument("--download", type=int, default=10, help="candidates to download per animal")
    ap.add_argument("--cutouts", type=int, default=0,
                    help="test cutouts per animal (default none: cut out only what you pick)")
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args()

    catalog = {r["common_name"].lower(): r for r in load_catalog(a.category)}
    if a.all:
        wanted = list(catalog.values())
    else:
        names = (a.animals.split(",") if a.animals else []) + (
            [l.strip() for l in Path(a.list).read_text().splitlines() if l.strip() and not l.startswith("#")]
            if a.list else [])
        missing = [n for n in names if n.strip().lower() not in catalog]
        if missing:
            sys.exit(f"Not in the {a.category} catalog: {', '.join(missing)}")
        wanted = [catalog[n.strip().lower()] for n in names]
    if not wanted:
        sys.exit("Nothing to do: pass --animals, --list or --all")

    for i, animal in enumerate(wanted, start=1):
        done = CAND / slugify(animal["common_name"]) / "candidates.json"
        if done.exists() and not a.refresh:
            print(f"[{i}/{len(wanted)}] {animal['common_name']}: already searched (use --refresh)")
            continue
        t = time.time()
        try:
            r = process_animal(animal, a.category, a.download, a.cutouts)
        except Exception as e:  # noqa: BLE001
            print(f"[{i}/{len(wanted)}] {animal['common_name']}: FAILED ({e})")
            continue
        best = r["candidates"][0] if r["candidates"] else None
        print(f"[{i}/{len(wanted)}] {animal['common_name']}: {r['found']} found, {len(r['rejected'])} rejected, "
              f"{len(r['candidates'])} downloaded, best score {best['score'] if best else '-'} "
              f"({time.time() - t:.0f}s)")


if __name__ == "__main__":
    main()
