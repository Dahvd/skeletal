"""
Skeleton extraction: turn a photo or plate into a centered, transparent 1200x800 cutout.

Two methods:
  threshold - light bones on a dark background: alpha from brightness (keeps thin bones best)
  rembg     - AI background removal (BiRefNet) for light or busy backgrounds

`auto_spec` picks a method and settings from the image itself; any spec key can be
overridden per image (crop, flip, rotate, lo/hi, brighten, keep_largest, drop_lines...).
`cutout_metrics` scores a cutout so candidates can be ranked without a human.
"""
from __future__ import annotations

import io
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

CANVAS = (1200, 800)
FIT = (1040, 680)


# ---------------------------------------------------------------- loading

def strip_svg_text(svg_bytes: bytes) -> bytes:
    """Remove <text>/<tspan> (any namespace) so labels never become 'bone' pixels."""
    root = ET.fromstring(svg_bytes)
    for parent in root.iter():
        for child in list(parent):
            if child.tag.rsplit("}", 1)[-1] in ("text", "tspan"):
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
    img = Image.open(path)
    img.load()
    return img.convert("RGBA")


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


def keep_largest_blob(mask: np.ndarray, bridge: int = 6) -> np.ndarray:
    """Largest blob, after bridging small gaps so a skeleton's loose bones stay together."""
    labels, n = ndimage.label(ndimage.binary_dilation(mask, iterations=bridge))
    if n <= 1:
        return mask
    areas = ndimage.sum(mask, labels, index=np.arange(1, n + 1))
    return mask & (labels == (np.argmax(areas) + 1))


def threshold_alpha(img: Image.Image, spec: dict) -> Image.Image:
    arr = np.asarray(img).astype(np.float32)
    lum = luminance(arr[..., :3])
    lo, hi = spec["lo"], spec["hi"]
    soft = np.clip((lum - lo) / (hi - lo), 0, 1)
    core = clean_components(lum >= (lo + hi) / 2, spec["min_area"],
                            drop_lines=spec.get("drop_lines", False))
    if spec.get("keep_largest"):
        core = keep_largest_blob(core)
    near = ndimage.binary_dilation(core, iterations=2)  # soft ramp 2px past the core
    alpha = soft * near
    alpha[alpha < 0.04] = 0
    out = arr.copy()
    out[..., 3] = alpha * 255
    return Image.fromarray(out.astype(np.uint8), "RGBA")


_sessions: dict = {}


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


# ---------------------------------------------------------------- finishing

def brighten(img: Image.Image) -> Image.Image:
    """Stretch the opaque pixels' brightness, lift shadows, and warm toward bone colour."""
    arr = np.asarray(img).astype(np.float32)
    rgb, a = arr[..., :3], arr[..., 3]
    lum = luminance(rgb)
    vis = a > 128
    if not vis.any():
        return img
    lo, hi = np.percentile(lum[vis], [2, 98])
    t = np.clip((lum - lo) / max(hi - lo, 1), 0, 1) ** 0.6
    shade = (60 + 175 * t)[..., None]
    bone = np.array([1.0, 0.94, 0.82])
    chroma = rgb / np.maximum(lum[..., None], 1)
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
    img = img.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")  # premultiplied: no halos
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


# ---------------------------------------------------------------- automatic settings

def border_stats(img: Image.Image) -> dict:
    """Brightness of the outer 4% ring: a plain, dark ring means threshold will work."""
    lum = luminance(np.asarray(img.convert("RGB")).astype(np.float32))
    h, w = lum.shape
    k = max(4, int(min(h, w) * 0.04))
    ring = np.concatenate([lum[:k].ravel(), lum[-k:].ravel(), lum[:, :k].ravel(), lum[:, -k:].ravel()])
    p10, p50, p90, p98 = np.percentile(ring, [10, 50, 90, 98])
    return {"median": float(p50), "spread": float(p90 - p10), "p98": float(p98)}


def auto_spec(img: Image.Image) -> dict:
    b = border_stats(img)
    min_area = max(40, int(img.width * img.height * 0.00004))
    if b["median"] < 75 and b["spread"] < 60:
        lo = float(np.clip(b["p98"] + 20, 40, 150))
        return {"method": "threshold", "lo": lo, "hi": lo + 55, "min_area": min_area}
    return {"method": "rembg", "model": "birefnet-general-lite", "keep_largest": True,
            "min_area": max(200, min_area)}


def bone_only(cut: Image.Image, dark: float = 55, cool: float = 8) -> Image.Image:
    """Drop what the background remover kept but isn't bone: black mounting rods and wires
    (very dark) and painted/grey-blue stands and plinths (bluer than red; bone is cream to
    tan, so red >= blue). Then keep the skeleton's own blob."""
    a = np.asarray(cut).astype(np.float32)
    alpha = a[..., 3]
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = luminance(a[..., :3])
    non_bone = (lum < dark) | (b - r > cool)
    # Erase only solid non-bone regions, not the odd dark pixel inside a bone.
    non_bone = ndimage.binary_opening(non_bone, iterations=1) & (alpha > 0)
    keep = (alpha > 0) & ~non_bone
    keep = ndimage.binary_opening(keep, iterations=1)  # snap off hairline rod remnants
    keep = keep_largest_blob(keep)
    a[..., 3] = np.where(keep, alpha, 0)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def erase_supports(cut: Image.Image, erase: list, rods: list, rod_px: int = 12) -> Image.Image:
    """Hand-placed fixes for mounts the automatic steps miss. Boxes are [left, top, right,
    bottom] as shares of the specimen's bounding box (what the preview grid shows).
    erase: clear everything in the box.  rods: clear only parts thinner than rod_px
    (working-resolution pixels) in the box, so bones the rod crosses survive."""
    bb = cut.getbbox()
    if not bb:
        return cut
    a = np.asarray(cut).copy()
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]

    def px(box):
        l, t, r, b = box
        return (bb[0] + round(l * bw), bb[1] + round(t * bh), bb[0] + round(r * bw), bb[1] + round(b * bh))

    for box in erase:
        x0, y0, x1, y1 = px(box[:4])
        if len(box) > 4:  # [l, t, r, b, min_lum]: keep only bright bone, drop dimmer mount (e.g. acrylic)
            region = a[y0:y1, x0:x1]
            dim = luminance(region[..., :3].astype(np.float32)) < box[4]
            region[..., 3][dim] = 0
        else:
            a[y0:y1, x0:x1, 3] = 0
    if rods:
        solid = a[..., 3] > 0
        thick = ndimage.binary_dilation(ndimage.binary_erosion(solid, iterations=rod_px // 2),
                                        iterations=rod_px // 2 + 1)
        for box in rods:
            x0, y0, x1, y1 = px(box)
            region = a[y0:y1, x0:x1, 3]
            region[~thick[y0:y1, x0:x1]] = 0
        # tidy: crumbs left behind by the cut
        labels, n = ndimage.label(a[..., 3] > 0, structure=np.ones((3, 3)))
        if n > 1:
            areas = ndimage.sum(a[..., 3] > 0, labels, index=np.arange(1, n + 1))
            small = np.isin(labels, np.nonzero(areas < areas.max() * 0.002)[0] + 1)
            a[small, 3] = 0
    return Image.fromarray(a, "RGBA")


def erase_rod_lines(cut: Image.Image, lines: list) -> Image.Image:
    """Erase a slanted mounting rod: [x0, y0, x1, y1, half_width, max_lum] in shares of the
    specimen's bounding box. Only pixels darker than max_lum near the line go, so brighter
    bones in front of the rod stay."""
    bb = cut.getbbox()
    if not bb:
        return cut
    a = np.asarray(cut).copy()
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
    ys, xs = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    u, v = (xs - bb[0]) / bw, (ys - bb[1]) / bh  # shares of the box
    lum = luminance(a[..., :3].astype(np.float32))
    for line in lines:
        x0, y0, x1, y1, hw, max_lum = line[:6]
        fill = len(line) > 6 and line[6]
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((u - x0) * dx + (v - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        near = np.abs(u - (x0 + t * dx)) <= hw
        near &= (v >= min(y0, y1)) & (v <= max(y0, y1))
        gone = near & (lum < max_lum)
        a[..., 3][gone] = 0
        if fill:  # where bone shows on both sides of the rod, bridge it with their colours
            _bridge_rows(a, gone)
    return Image.fromarray(a, "RGBA")


def _bridge_rows(a: np.ndarray, gone: np.ndarray, max_gap: int = 80) -> None:
    for y in np.nonzero(gone.any(axis=1))[0]:
        xs = np.nonzero(gone[y])[0]
        runs = np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1)
        for run in runs:
            l, r = run[0] - 1, run[-1] + 1
            if l < 0 or r >= a.shape[1] or len(run) > max_gap:
                continue
            if a[y, l, 3] < 200 or a[y, r, 3] < 200:
                continue
            w = np.linspace(0, 1, len(run) + 2)[1:-1, None]
            a[y, run, :] = ((1 - w) * a[y, l, :].astype(np.float32) + w * a[y, r, :]).astype(np.uint8)


def process(img: Image.Image, spec: dict) -> tuple[Image.Image, Image.Image]:
    """Apply a spec. Returns (cutout at working resolution, final 1200x800 canvas)."""
    if "crop" in spec:
        l, t, r, b = spec["crop"]
        img = img.crop((round(l * img.width), round(t * img.height),
                        round(r * img.width), round(b * img.height)))
    cut = threshold_alpha(img, spec) if spec["method"] == "threshold" else rembg_alpha(img, spec)
    if spec.get("bone_only", True):
        cut = bone_only(cut, spec.get("dark", 55), spec.get("cool", 8))
    if spec.get("cut_below"):  # erase a stand/plinth: everything below this share of the specimen's height
        bb = cut.getbbox()
        if bb:
            y = round(bb[1] + spec["cut_below"] * (bb[3] - bb[1]))
            a = np.asarray(cut).copy()
            a[y:, :, 3] = 0
            cut = Image.fromarray(a, "RGBA")
    if spec.get("erase") or spec.get("rods"):
        cut = erase_supports(cut, spec.get("erase", []), spec.get("rods", []), spec.get("rod_px", 12))
    if spec.get("rod_lines"):
        cut = erase_rod_lines(cut, spec["rod_lines"])
    brighten_it = spec.get("brighten")
    if brighten_it is None:  # auto: lift dark specimens so they read on the dark pit
        a = np.asarray(cut)
        vis = a[..., 3] > 128
        brighten_it = bool(vis.any() and luminance(a[..., :3][vis].astype(np.float32)).mean() < 90)
    if brighten_it:
        cut = brighten(cut)
    if spec.get("flip"):
        cut = cut.transpose(Image.FLIP_LEFT_RIGHT)
    if spec.get("rotate"):
        cut = cut.rotate(spec["rotate"], expand=True, resample=Image.BICUBIC)
    final = fit_on_canvas(cut)
    if spec["method"] == "threshold":
        final = drop_dark_specks(final)
    return cut, final


def cutout_metrics(cut: Image.Image) -> dict:
    """How clean is this cutout? Used to rank candidates automatically."""
    a = np.asarray(cut.getchannel("A")) > 0
    h, w = a.shape
    total = int(a.sum())
    if total == 0:
        return {"opaque": 0.0, "largest_share": 0.0, "pieces": 0, "touches_edge": 1.0, "bbox_fill": 0.0}
    labels, n = ndimage.label(a, structure=np.ones((3, 3)))
    areas = ndimage.sum(a, labels, index=np.arange(1, n + 1))
    big = areas[areas > total * 0.002]
    edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    ys, xs = np.nonzero(a)
    bbox = (xs.max() - xs.min() + 1) * (ys.max() - ys.min() + 1)
    return {
        "opaque": round(total / a.size, 4),
        "largest_share": round(float(areas.max() / total), 3),
        "pieces": int(len(big)),
        "touches_edge": round(float(edge.mean()), 4),  # >0: skeleton probably cropped by the photo
        "bbox_fill": round(float(bbox / a.size), 3),
    }
