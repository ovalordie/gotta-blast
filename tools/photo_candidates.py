"""Find candidate destination photos on Wikimedia Commons and lay them out on contact sheets.

Runs in GitHub Actions (it needs the open internet):
    python tools/photo_candidates.py --places site/data/places.json --out photo-candidates [--codes DEN,LAS]

For each airport it looks at the city's Wikipedia article images and a Commons search, drops maps,
flags, logos and collages, keeps freely licensed landscape photos, scores them, and saves the top
few as small JPEGs with their credits, plus contact sheets for picking by eye.
"""
from __future__ import annotations

import argparse
import html
import io
import json
import os
import re
import time
import urllib.parse
import urllib.request

UA = "GottaBlast/1.0 (https://github.com/ovalordie/gotta-blast; personal flight finder)"
WP = "https://en.wikipedia.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
WIKIDATA = "https://www.wikidata.org/w/api.php"

BAD = re.compile(r"montage|collage|composite|map|flag|seal|logo|icon|locator|diagram|chart|sign\b|coat.of.arms|"
                 r"population|census|svg|portrait|plaque|banner|stamp|ticket|poster|graph|outline|blank|"
                 r"interior|inside|lobby|mosaic|aerial.photo.of.airport|terminal|runway|airport|stadium|ballpark|"
                 r"\bfield\b|arena|\bbus\b|\bISS\b|from.space|satellite|nasa|restaurant|\bshop|store\b|crowd|"
                 r"parade|pride|bikini|people|protest|flood|storm|damage|fire\b|accident|construction|bird.?s.eye|"
                 r"lithograph|engraving|painting|drawing|illustration|\b1[5-9]\d\d\b|aircraft|airliner|boeing|airbus", re.I)
GOOD = re.compile(r"skyline|panorama|beach|harbou?r|bay\b|coast|downtown|waterfront|view|sunset|sunrise|"
                  r"night|river|lake|mountain|old.town|plaza|square|boardwalk|marina|canal|cityscape|aerial", re.I)
MEH = re.compile(r"church|cathedral|courthouse|capitol|city.hall|museum|station|hotel|school|university|"
                 r"house|statue|monument|building|tower\b|library|stadium|arena|mall|office|street.sign", re.I)
FREE = re.compile(r"^(cc[ -]by|cc0|public domain|pd|attribution)", re.I)


def get_json(url: str, params: dict) -> dict:
    q = url + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    req = urllib.request.Request(q, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=40).read())
        except Exception:
            time.sleep(2 + attempt * 3)
    return {}


def get_bytes(url: str) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            return urllib.request.urlopen(req, timeout=60).read()
        except Exception:
            time.sleep(2 + attempt * 3)
    return None


def strip_html(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()


STATES = dict(x.split(":") for x in (
    "AL:Alabama AK:Alaska AZ:Arizona AR:Arkansas CA:California CO:Colorado CT:Connecticut DE:Delaware FL:Florida "
    "GA:Georgia HI:Hawaii ID:Idaho IL:Illinois IN:Indiana IA:Iowa KS:Kansas KY:Kentucky LA:Louisiana ME:Maine "
    "MD:Maryland MA:Massachusetts MI:Michigan MN:Minnesota MS:Mississippi MO:Missouri MT:Montana NE:Nebraska "
    "NV:Nevada NH:New_Hampshire NJ:New_Jersey NM:New_Mexico NY:New_York NC:North_Carolina ND:North_Dakota OH:Ohio "
    "OK:Oklahoma OR:Oregon PA:Pennsylvania RI:Rhode_Island SC:South_Carolina SD:South_Dakota TN:Tennessee TX:Texas "
    "UT:Utah VT:Vermont VA:Virginia WA:Washington WV:West_Virginia WI:Wisconsin WY:Wyoming PR:Puerto_Rico").split())


def article_title(place: dict) -> str | None:
    city = place["city"]
    # exact titles first ("City, State" is Wikipedia's form for US places), skipping disambiguation pages
    tries = [city]
    st = STATES.get(place.get("state") or "")
    if place.get("domestic") and st and "," not in city:
        tries.insert(0, f"{city}, {st.replace('_', ' ')}")
    for t in tries:
        r = get_json(WP, {"action": "query", "titles": t, "redirects": 1, "prop": "pageprops"})
        for p in (r.get("query") or {}).get("pages", []):
            if not p.get("missing") and "disambiguation" not in (p.get("pageprops") or {}):
                return p["title"]
    hint = place.get("state") if place.get("domestic") else place.get("countryName")
    for q in ([f"{city} {hint}", city] if hint else [city]):
        r = get_json(WP, {"action": "query", "list": "search", "srsearch": q, "srlimit": 1})
        hits = (r.get("query") or {}).get("search") or []
        if hits:
            return hits[0]["title"]
    return None


def candidate_titles(place: dict) -> tuple[list[str], set[str], set[str]]:
    """Titles to consider, the article's lead image, and Wikidata's chosen image for the place."""
    titles, lead, chosen = [], set(), set()
    t = article_title(place)
    if t:
        r = get_json(WP, {"action": "query", "titles": t, "prop": "images|pageimages|pageprops", "imlimit": 120,
                          "piprop": "original", "redirects": 1})
        for p in (r.get("query") or {}).get("pages", []):
            for im in p.get("images", []):
                titles.append(im["title"])
            orig = (p.get("original") or {}).get("source", "")
            if orig:
                lead.add("File:" + urllib.parse.unquote(orig.rsplit("/", 1)[-1]).replace("_", " "))
            qid = (p.get("pageprops") or {}).get("wikibase_item")
            if qid:
                w = get_json(WIKIDATA, {"action": "wbgetclaims", "entity": qid, "property": "P18"})
                for c in (w.get("claims") or {}).get("P18", []):
                    v = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
                    if v:
                        chosen.add("File:" + v)
    titles = list(chosen) + list(lead) + titles
    city = place["city"].split("/")[0].split(",")[0]
    extras = ["skyline", "beach" if place.get("beach") else "downtown", "panorama", "landscape"]
    for extra in extras:
        for q in (f'"{city}" {extra} incategory:Quality_images', f'"{city}" {extra} filetype:bitmap'):
            r = get_json(COMMONS, {"action": "query", "list": "search", "srnamespace": 6, "srlimit": 12, "srsearch": q})
            for h in (r.get("query") or {}).get("search", []):
                titles.append(h["title"])
    seen, out = set(), []
    for t in titles:
        if t not in seen and t.lower().endswith((".jpg", ".jpeg")) and (t in chosen or not BAD.search(t)):
            seen.add(t)
            out.append(t)
    return out[:120], lead, chosen


def image_info(titles: list[str]) -> list[dict]:
    out = []
    for i in range(0, len(titles), 40):
        r = get_json(COMMONS, {"action": "query", "titles": "|".join(titles[i:i + 40]), "prop": "imageinfo|categories",
                               "iiprop": "url|size|extmetadata|mime", "iiurlwidth": 900, "cllimit": 50})
        for p in (r.get("query") or {}).get("pages", []):
            ii = (p.get("imageinfo") or [None])[0]
            if not ii:
                continue
            md = ii.get("extmetadata") or {}
            cats = " ".join(c["title"] for c in p.get("categories", []))
            out.append({
                "title": p["title"], "w": ii.get("width", 0), "h": ii.get("height", 0), "mime": ii.get("mime"),
                "thumb": ii.get("thumburl"), "page": ii.get("descriptionurl"),
                "license": strip_html((md.get("LicenseShortName") or {}).get("value", "")),
                "artist": strip_html((md.get("Artist") or {}).get("value", ""))[:120],
                "quality": bool(re.search(r"Quality images|Featured pictures|Valued images", cats)),
            })
    return out


def score(c: dict, lead: set[str], chosen: set[str]) -> float:
    if c["mime"] != "image/jpeg" or c["w"] < 1400 or not c["h"]:
        return -99
    ratio = c["w"] / c["h"]
    if ratio < 1.15 or ratio > 2.4:
        return -99
    if not FREE.search(c["license"] or ""):
        return -99
    s = 0.0
    name = c["title"]
    s += 3 if GOOD.search(name) else 0
    s -= 2 if MEH.search(name) else 0
    s += 3 if c["quality"] else 0
    s += 2 if name in lead else 0
    s += 4 if name in chosen else 0
    s += 1 if c["w"] >= 3000 else 0
    s += 0.5 if 1.4 <= ratio <= 1.9 else 0
    return s


def contact_sheets(rows: list[tuple[str, list[str]]], out_dir: str, per_sheet: int = 8) -> None:
    from PIL import Image, ImageDraw, ImageFont

    cell_w, cell_h, label_h = 260, 165, 22
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
    except Exception:
        font = ImageFont.load_default()
    os.makedirs(os.path.join(out_dir, "sheets"), exist_ok=True)
    for n in range(0, len(rows), per_sheet):
        chunk = rows[n:n + per_sheet]
        sheet = Image.new("RGB", (cell_w * 7, (cell_h + label_h) * len(chunk)), "white")
        d = ImageDraw.Draw(sheet)
        for r, (code, files) in enumerate(chunk):
            y = r * (cell_h + label_h)
            d.text((8, y + 4), code, fill="black", font=font)
            for i, f in enumerate(files[:6]):
                try:
                    im = Image.open(f).convert("RGB")
                    im.thumbnail((cell_w - 6, cell_h - 6))
                    x = cell_w * (i + 1)
                    sheet.paste(im, (x + 3, y + label_h))
                    d.text((x + 6, y + 4), str(i), fill="red", font=font)
                except Exception:
                    pass
        sheet.save(os.path.join(out_dir, "sheets", f"sheet-{n // per_sheet:02d}.jpg"), quality=78)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--places", required=True)
    ap.add_argument("--content", default="site/content/destinations.json")
    ap.add_argument("--out", default="photo-candidates")
    ap.add_argument("--codes", default="")
    ap.add_argument("--keep", type=int, default=6)
    args = ap.parse_args()

    places = json.load(open(args.places))
    try:
        content = json.load(open(args.content))
    except Exception:
        content = {}
    codes = [c.strip() for c in args.codes.split(",") if c.strip()] or sorted(places)
    os.makedirs(args.out, exist_ok=True)
    meta, rows = {}, []
    for code in codes:
        p = dict(places.get(code) or {})
        if not p:
            continue
        info = content.get(code) or {}
        if code in ("ORD", "MDW"):
            continue
        city = info.get("photoQuery") or info.get("city") or p.get("metro") or p.get("city") or code
        p["city"] = re.sub(r"\s*\(.*?\)", "", city).split("/")[0].strip()
        p["beach"] = "beach" in (info.get("tags") or [])
        titles, lead, chosen = candidate_titles(p)
        cands = sorted(image_info(titles), key=lambda c: score(c, lead, chosen), reverse=True)
        cands = [c for c in cands if score(c, lead, chosen) > -50][:args.keep]
        files = []
        for i, c in enumerate(cands):
            b = get_bytes(c["thumb"]) if c.get("thumb") else None
            if not b:
                continue
            path = os.path.join(args.out, code, f"{i}.jpg")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "wb").write(b)
            files.append(path)
            c["file"] = path
        meta[code] = cands
        rows.append((code, files))
        print(code, p["city"], len(titles), "titles,", len(files), "kept", flush=True)
    json.dump(meta, open(os.path.join(args.out, "candidates.json"), "w"), indent=1)
    contact_sheets(rows, args.out)


if __name__ == "__main__":
    main()
