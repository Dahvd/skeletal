"""
Wikimedia Commons search with license vetting.

Every candidate keeps the exact license, creator, credit and file-page URL as Commons
reported them at download time, so credits are reproducible and auditable.

Allowed: CC0, public domain, CC BY, CC BY-SA (any version).
Rejected: anything NC (non-commercial) or ND (no derivatives: a cutout is a derivative),
fair-use / unknown licenses, and files tagged for deletion or copyright problems.
"Flickr: no known copyright restrictions" is allowed but flagged as lower trust.
"""
from __future__ import annotations

import html
import re
import time

import requests

API = "https://commons.wikimedia.org/w/api.php"
# Generic, descriptive client name (Wikimedia asks for one); no personal details.
UA = "SkeletalSpecimenCurator/0.1 (educational skeleton-guessing game; image curation script)"
_session = requests.Session()
_session.headers["User-Agent"] = UA

TROUBLE_CATEGORIES = (
    "deletion request", "copyright violation", "possible copyright", "possibly unfree",
    "media without a license", "media without a source", "unclear copyright", "no permission",
    "media missing permission", "copyvio", "fair use", "non-free",
)


def api(**params) -> dict:
    params.update(format="json", formatversion="2", maxlag="5")
    for attempt in range(8):
        try:
            r = _session.get(API, params=params, timeout=40)
        except (requests.ConnectionError, requests.Timeout):
            time.sleep(min(5 * 2 ** attempt, 120))  # dropped connection: wait and retry
            continue
        lagged = r.status_code == 200 and '"code":"maxlag"' in r.text[:300].replace(" ", "")
        if r.status_code in (429, 503) or lagged:
            retry = r.headers.get("Retry-After")
            time.sleep(float(retry) if retry and retry.isdigit() else min(5 * 2 ** attempt, 120))
            continue
        r.raise_for_status()
        data = r.json()
        err = data.get("error")
        if err:  # an error body used to look like "no results"; retry throttling, fail on the rest
            if err.get("code") in ("ratelimited", "maxlag", "cirrussearch-too-busy-error",
                                   "internal_api_error_DBQueryTimeoutError"):
                time.sleep(min(5 * 2 ** attempt, 120))
                continue
            raise RuntimeError(f"Commons API error: {err.get('code')}: {err.get('info', '')[:120]}")
        return data
    raise RuntimeError("Commons API kept rate-limiting; try again later")


_last_download = 0.0
DOWNLOAD_GAP = 1.5  # seconds between image downloads; Wikimedia throttles bursts


def download(url: str, dest) -> None:
    """Polite download: paced, honours Retry-After, backs off on 429/503."""
    global _last_download
    url = url.split("?utm_")[0]
    for attempt in range(6):
        wait = DOWNLOAD_GAP - (time.time() - _last_download)
        if wait > 0:
            time.sleep(wait)
        r = _session.get(url, timeout=90)
        _last_download = time.time()
        if r.status_code in (429, 503):
            retry = r.headers.get("Retry-After")
            time.sleep(float(retry) if retry and retry.isdigit() else 10 * (attempt + 1))
            continue
        r.raise_for_status()
        if not r.headers.get("content-type", "").startswith("image/"):
            raise RuntimeError(f"not an image ({r.headers.get('content-type')})")
        dest.write_bytes(r.content)
        return
    raise RuntimeError("rate-limited too long")


def strip_html(s: str | None) -> str:
    if not s:
        return ""
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


# ---------------------------------------------------------------- licenses

def vet_license(em: dict) -> dict:
    """Classify a file's license from Commons extmetadata."""
    code = (em.get("License", {}).get("value") or "").lower().strip()
    short = strip_html(em.get("LicenseShortName", {}).get("value"))
    url = strip_html(em.get("LicenseUrl", {}).get("value"))
    low = short.lower()
    out = {"license": short or code, "license_code": code, "license_url": url, "trust": "normal"}

    if re.search(r"(^|[-\s])n[cd]([-\s]|$)", code) or re.search(r"\bn[cd]\b|noncommercial|no ?deriv", low):
        return {**out, "ok": False, "reason": f"non-commercial or no-derivatives license ({short or code})"}
    if code.startswith("cc0") or low.startswith("cc0"):
        return {**out, "ok": True, "license": "CC0"}
    if code.startswith("pd") or "public domain" in low:
        return {**out, "ok": True, "license": short or "Public domain"}
    m = re.match(r"cc-by(-sa)?-([\d.]+)", code)
    if m:
        name = f"CC BY{'-SA' if m.group(1) else ''} {m.group(2)}"
        return {**out, "ok": True, "license": name}
    if "no restrictions" in low or "no known copyright" in low:
        return {**out, "ok": True, "license": "No known copyright restrictions", "trust": "low"}
    return {**out, "ok": False, "reason": f"license not on the allow-list ({short or code or 'none'})"}


# ---------------------------------------------------------------- search

def search_categories(query: str, limit: int = 15) -> list[str]:
    time.sleep(1.0)  # Commons search is the most easily overloaded part of the API
    r = api(action="query", list="search", srnamespace=14, srsearch=query, srlimit=limit)
    return [s["title"] for s in r.get("query", {}).get("search", [])]


def category_members(cat: str, kind: str = "file", limit: int = 200) -> list[str]:
    out, cont = [], {}
    while len(out) < limit:
        r = api(action="query", list="categorymembers", cmtitle=cat, cmtype=kind,
                cmlimit=min(200, limit - len(out)), **cont)
        out += [m["title"] for m in r.get("query", {}).get("categorymembers", [])]
        if "continue" not in r:
            break
        cont = {"cmcontinue": r["continue"]["cmcontinue"]}
    return out


def search_files(query: str, limit: int = 40) -> list[str]:
    time.sleep(1.0)
    r = api(action="query", list="search", srnamespace=6, srsearch=query, srlimit=limit)
    return [s["title"] for s in r.get("query", {}).get("search", [])]


def file_info(titles: list[str], thumb_width: int = 1920) -> list[dict]:
    """Size, mime, thumbnail URL, license metadata and categories for up to 50 titles at a time.

    thumb_width must be one of Wikimedia's standard steps (… 960, 1280, 1920, 3840): other
    widths are rate-limited hard (HTTP 429). See mediawiki.org/wiki/Common_thumbnail_sizes.
    """
    out = []
    for i in range(0, len(titles), 50):
        batch = titles[i:i + 50]
        r = api(action="query", titles="|".join(batch), prop="imageinfo|categories",
                iiprop="url|size|mime|extmetadata", iiurlwidth=thumb_width, cllimit="max")
        for p in r.get("query", {}).get("pages", []):
            if "imageinfo" not in p:
                continue
            ii = p["imageinfo"][0]
            em = ii.get("extmetadata", {})
            cats = [c["title"].removeprefix("Category:") for c in p.get("categories", [])]
            out.append({
                "title": p["title"],
                "page_url": ii.get("descriptionurl"),
                "width": ii.get("width"),
                "height": ii.get("height"),
                "mime": ii.get("mime"),
                "thumb_url": ii.get("thumburl") or ii.get("url"),
                "creator": strip_html(em.get("Artist", {}).get("value")),
                "credit": strip_html(em.get("Credit", {}).get("value"))[:300],
                "description": strip_html(em.get("ImageDescription", {}).get("value"))[:500],
                "date": strip_html(em.get("DateTimeOriginal", {}).get("value") or em.get("DateTime", {}).get("value")),
                "restrictions": strip_html(em.get("Restrictions", {}).get("value")),
                "categories": cats,
                "license_info": vet_license(em),
            })
    return out


def has_trouble(info: dict) -> str | None:
    for c in info["categories"]:
        lc = c.lower()
        if any(t in lc for t in TROUBLE_CATEGORIES):
            return f"tagged on Commons: {c}"
    return None
