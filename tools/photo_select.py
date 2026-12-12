"""Download the photos picked from the contact sheets, in two sizes, and write their credits.

    python tools/photo_select.py --picks site/photos/picks.json --candidates photo-candidates/candidates.json

picks.json maps an airport code to a candidate index (from the sheets) or to a Commons file title.
Writes site/photos/<CODE>.jpg (1600px wide), site/photos/<CODE>-s.jpg (720px) and credits.json.
"""
import argparse
import io
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from photo_candidates import COMMONS, get_bytes, get_json, strip_html  # noqa: E402


def info(title: str, width: int) -> dict | None:
    r = get_json(COMMONS, {"action": "query", "titles": title, "prop": "imageinfo",
                           "iiprop": "url|size|extmetadata", "iiurlwidth": width})
    for p in (r.get("query") or {}).get("pages", []):
        ii = (p.get("imageinfo") or [None])[0]
        if ii:
            md = ii.get("extmetadata") or {}
            return {"thumb": ii.get("thumburl"), "page": ii.get("descriptionurl"), "title": p["title"],
                    "license": strip_html((md.get("LicenseShortName") or {}).get("value", "")),
                    "artist": strip_html((md.get("Artist") or {}).get("value", ""))[:120]}
    return None


def save_jpeg(data: bytes, path: str, width: int, quality: int) -> None:
    from PIL import Image

    im = Image.open(io.BytesIO(data)).convert("RGB")
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--picks", default="site/photos/picks.json")
    ap.add_argument("--candidates", default="photo-candidates/candidates.json")
    ap.add_argument("--out", default="site/photos")
    args = ap.parse_args()
    picks = json.load(open(args.picks))
    cands = json.load(open(args.candidates)) if os.path.exists(args.candidates) else {}
    credits_path = os.path.join(args.out, "credits.json")
    credits = json.load(open(credits_path)) if os.path.exists(credits_path) else {}
    for code, pick in picks.items():
        if pick is None or pick == "none":
            continue
        if isinstance(pick, int):
            try:
                title = cands[code][pick]["title"]
            except (KeyError, IndexError):
                print(code, "no such candidate", pick)
                continue
        else:
            title = pick
        if credits.get(code, {}).get("title") == title and os.path.exists(os.path.join(args.out, f"{code}.jpg")):
            continue
        big = info(title, 1600)
        if not big or not big.get("thumb"):
            print(code, "no image info for", title)
            continue
        data = get_bytes(big["thumb"])
        if not data:
            print(code, "download failed")
            continue
        save_jpeg(data, os.path.join(args.out, f"{code}.jpg"), 1600, 74)
        save_jpeg(data, os.path.join(args.out, f"{code}-s.jpg"), 720, 72)
        credits[code] = {"title": big["title"], "artist": big["artist"], "license": big["license"], "page": big["page"]}
        print(code, "saved", big["title"])
    json.dump(dict(sorted(credits.items())), open(credits_path, "w"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
