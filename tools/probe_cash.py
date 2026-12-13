"""Compare fast-flights' parser with ours on live Google Flights pages (run from a GitHub runner)."""
import json
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from scraper.gflights import GoogleFlights, build_tfs, parse_page, normalize  # noqa: E402

g = GoogleFlights(min_gap=3, max_gap=5)
t = date.today()
cases = [("CUN", 9, ["ORD", "MDW"]), ("CUN", 9, ["ORD"]), ("CUN", 9, ["MDW"]), ("CUN", 30, ["ORD", "MDW"]), ("PVR", 9, ["ORD", "MDW"]), ("PVR", 9, ["ORD"]), ("MBJ", 12, ["ORD", "MDW"]), ("SJD", 12, ["ORD", "MDW"])]
summary = []
for dest, off, origins in cases:
    d = t + timedelta(days=off)
    params = {"tfs": build_tfs(origins, [dest], d), "hl": "en-US", "curr": "USD"}
    page = g._fetch(params)
    if "ds:1" not in page:
        import re
        title = re.search(r"<title>(.*?)</title>", page, re.S)
        print(f"  bare page: {len(page)} bytes, title={title.group(1)[:80] if title else None!r}, "
              f"scripts={page.count('<script')}, AF_init={page.count('AF_initDataCallback')}, keys={re.findall(r'key: ?.(ds:[0-9]+)', page)[:8]}", flush=True)
        page = g._fetch(params)
    try:
        from fast_flights.parser import parse
        old = f"{len(parse(page))} ok"
    except Exception as e:
        old = f"error {type(e).__name__}: {e}"
    try:
        new = parse_page(page)
        rows = normalize(new, 6)
        info = f"{len(new)} parsed, {len(rows)} kept; cheapest " + ", ".join(
            f"${r['price']} {r['code'] or '/'.join(r['airlines'])} {r['dep'][11:]} {r['stops']}st {r['dur']}m {'+'.join(l['fn'] for l in r['legs'])}" for r in rows[:3])
    except Exception as e:
        info = f"error {type(e).__name__}: {e}"
    line = f"{"+".join(origins)}-{dest} {d}: fast-flights {old} | ours {info}"
    print(line, flush=True)
    summary.append(line)
json.dump(summary, open("probe-cash.json", "w"), indent=1)
