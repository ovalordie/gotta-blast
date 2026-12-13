"""Scan Frontier and Google Flights, then merge the results into the site's data files.

    python -m scraper.run scan  --data data --out parts/0 --shard 0 --shards 3
    python -m scraper.run merge --data data --parts parts --site site/data

Each scan shard runs on its own GitHub Actions runner (its own IP), takes every Nth route, and
spends at most the configured minutes on each source. The merge step folds every shard's output
into data/ (kept on the repo's `data` branch) and writes the JSON files the site reads.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import random
import statistics
import sys
import threading
import time
import traceback
import zlib
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .frontier import Frontier, FrontierError
from .explore import Explore, ExploreError
from .gflights import CashError, GoogleFlights

HOME_TZ = ZoneInfo("America/Chicago")
MARKETS_MAX_AGE = 20 * 3600
PARTNER_ONLY_SKIP = 14 * 86400


# ---------------------------------------------------------------- file helpers

def load(path: str, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path: str, obj, pretty: bool = False) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if pretty:
            json.dump(obj, f, indent=1, ensure_ascii=False)
        else:
            json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


def local_today() -> date:
    return datetime.now(HOME_TZ).date()


def shard_of(key: str, n: int) -> int:
    return zlib.crc32(key.encode()) % n


def log(*a) -> None:
    print(datetime.now(HOME_TZ).strftime("%H:%M:%S"), *a, flush=True)


# ------------------------------------------------------------------- planning

def home_code(cfg: dict) -> str:
    return cfg.get("homeCode", "CHI")


def frontier_routes(cfg: dict, markets: dict) -> list[tuple[str, str, str]]:
    """(origin, dest, direction) for every Frontier city pair touching a home airport."""
    homes = cfg["homeAirports"]
    routes = markets.get("routes", {})
    out = []
    for h in homes:
        for d in routes.get(h, []):
            if d in homes:
                continue
            out.append((h, d, "out"))
            if h in routes.get(d, []):
                out.append((d, h, "back"))
    return out


def cash_dests(cfg: dict, markets: dict) -> list[str]:
    homes = set(cfg["homeAirports"])
    routes = markets.get("routes", {})
    dests = set(cfg.get("extraCashDestinations", []))
    for h in homes:
        dests.update(routes.get(h, []))
    return sorted(dests - homes)


def build_jobs(cfg: dict, state: dict, shard: int, shards: int, now: float, only_route: str | None):
    """Due jobs for this shard, most important first."""
    markets = state.get("markets") or {}
    today = local_today()
    late = datetime.now(HOME_TZ).hour >= 21
    health = state.get("health", {})
    done = state.get("jobs", {})
    fjobs, cjobs = [], []

    for ti, tier in enumerate(cfg["frontier"]["tiers"]):
        for (o, d, direction) in frontier_routes(cfg, markets):
            if direction != tier["direction"]:
                continue
            route = f"{o}-{d}"
            if only_route and route not in only_route:
                continue
            if shard_of(route, shards) != shard:
                continue
            h = health.get(route, {})
            if h.get("skipUntil", 0) > now:
                continue
            every = tier["everyMinutes"] * 60
            if h.get("seen") and not h.get("nonstop"):
                every *= 2  # connection-only routes refresh half as often
            for k in tier["daysAhead"]:
                if k == 0 and late:
                    continue
                day = today + timedelta(days=k)
                key = f"F|{route}|{day.isoformat()}"
                age = now - done.get(key, 0)
                if age >= every:
                    fjobs.append((ti, k, -age, o, d, day, key))

    hc = home_code(cfg)
    homes = cfg["homeAirports"]
    for ti, tier in enumerate(cfg["cash"]["tiers"]):
        for dest in cash_dests(cfg, markets):
            if tier["direction"] == "out":
                route, origins, dests = f"{hc}-{dest}", homes, [dest]
            else:
                route, origins, dests = f"{dest}-{hc}", [dest], homes
            if only_route and route not in only_route:
                continue
            if shard_of(route, shards) != shard:
                continue
            every = tier["everyMinutes"] * 60
            for k in tier["daysAhead"]:
                if k == 0 and late:
                    continue
                day = today + timedelta(days=k)
                key = f"C|{route}|{day.isoformat()}"
                age = now - done.get(key, 0)
                if age >= every:
                    cjobs.append((ti, k, -age, route, origins, dests, day, key))

    ejobs = []
    if not only_route:
        for ti, tier in enumerate((cfg.get("explore") or {}).get("tiers", [])):
            every = tier["everyMinutes"] * 60
            for k in range(tier["from"], tier["to"] + 1):
                day = today + timedelta(days=k)
                key = f"E|{day.isoformat()}"
                if shard_of(key, shards) != shard:
                    continue
                age = now - done.get(key, 0)
                if age >= every:
                    ejobs.append((ti, k, -age, day, key))

    fjobs.sort(key=lambda j: j[:3])
    cjobs.sort(key=lambda j: j[:3])
    ejobs.sort(key=lambda j: j[:3])
    return fjobs, cjobs, ejobs


# ----------------------------------------------------------------------- scan

def compact_frontier(flights: list[dict]) -> list[dict]:
    out = []
    for f in flights:
        row = {"fn": f["fn"], "dep": f["dep"], "arr": f["arr"], "dur": f["dur"], "stops": f["stops"]}
        if f["via"]:
            row["via"] = f["via"]
        if f["partner"]:
            row["partner"] = True
        if f.get("soldOut"):
            row["so"] = True
        if f["gwOpen"]:
            row["gw"] = f["gw"]
            if f["gwSeats"] is not None:
                row["gws"] = f["gwSeats"]
        for k in ("dd", "std", "miles"):
            if f.get(k):
                row[k] = f[k]
        out.append(row)
    return out


def scan_frontier(cfg, state, part, jobs, deadline, stats):
    fc = cfg["frontier"]
    fr = Frontier(fc["minGapSeconds"], fc["maxGapSeconds"])
    sched = dict(state.get("sched", {}))
    health = part["health"]
    blocks = layout = 0
    refresh_after = fc["scheduleRefreshDays"] * 86400
    for (_ti, _k, _age, o, d, day, key) in jobs:
        if time.time() > deadline:
            stats["stoppedFor"] = "time budget"
            break
        route = f"{o}-{d}"
        try:
            s = sched.get(route)
            if not s or time.time() - s.get("t", 0) > refresh_after:
                s = fr.schedule(o, d)
                s["t"] = int(time.time())
                sched[route] = s
                part["sched"][route] = s
                stats["schedules"] += 1
            iso = day.isoformat()
            if iso in s.get("disabled", []) or (s.get("last") and iso > s["last"]):
                part["frontier"].setdefault(route, {})[iso] = {"t": int(time.time()), "ns": True}
                part["jobs"][key] = int(time.time())
                stats["noService"] += 1
                continue
            res = fr.search(o, d, day)
        except FrontierError as e:
            if e.blocked:
                blocks += 1
                stats["blocked"] += 1
                log(f"frontier {route} {day}: blocked ({e})")
                if blocks >= fc["stopAfterConsecutiveBlocks"]:
                    stats["stoppedFor"] = f"blocked {blocks}x in a row"
                    break
                fr.reset()
                time.sleep(45 + random.uniform(0, 30))
            elif e.layout:
                layout += 1
                stats["layout"] += 1
                log(f"frontier {route} {day}: {e}")
                if layout >= 3:
                    stats["stoppedFor"] = "Frontier's page layout changed"
                    break
            else:
                stats["errors"] += 1
                log(f"frontier {route} {day}: {e}")
            continue
        except Exception as e:  # never let one odd page end the run
            stats["errors"] += 1
            log(f"frontier {route} {day}: unexpected {e!r}")
            continue
        blocks = 0
        now = int(time.time())
        flights = compact_frontier(res["flights"])
        entry = {"t": now, "f": flights}
        if res["gwOutOfRange"]:
            entry["oor"] = True
        part["frontier"].setdefault(route, {})[day.isoformat()] = entry
        part["jobs"][key] = now
        stats["ok"] += 1
        stats["gowild"] += sum(1 for f in flights if "gw" in f)

        h = dict(state.get("health", {}).get(route, {}))
        h.update(health.get(route, {}))
        h["seen"] = True
        if flights:
            h["empty"] = 0
            h["skipUntil"] = 0
            h["nonstop"] = h.get("nonstop", False) or any(f["stops"] == 0 and not f.get("partner") for f in flights)
            if all(f.get("partner") for f in flights):
                h["skipUntil"] = now + PARTNER_ONLY_SKIP
                h["partnerOnly"] = True
            else:
                h["partnerOnly"] = False
        else:
            h["empty"] = h.get("empty", 0) + 1
            if h["empty"] >= fc["emptyStreakLimit"]:
                h["skipUntil"] = now + fc["emptyStreakSkipDays"] * 86400
                h["empty"] = 0
        health[route] = h
    stats["requests"] = fr.requests


def scan_cash(cfg, part, jobs, deadline, stats):
    cc = cfg["cash"]
    gf = GoogleFlights(cc["minGapSeconds"], cc["maxGapSeconds"])
    blocks = 0
    for (_ti, _k, _age, route, origins, dests, day, key) in jobs:
        if time.time() > deadline:
            stats["stoppedFor"] = "time budget"
            break
        try:
            rows = gf.search(origins, dests, day, keep=cc["keepPerSearch"])
        except CashError as e:
            if e.blocked:
                blocks += 1
                stats["blocked"] += 1
                log(f"cash {route} {day}: blocked ({e})")
                if blocks >= cc["stopAfterConsecutiveBlocks"]:
                    stats["stoppedFor"] = f"blocked {blocks}x in a row"
                    break
                gf.reset()
                time.sleep(30 + random.uniform(0, 30))
            else:
                stats["errors"] += 1
                log(f"cash {route} {day}: {e}")
            continue
        except Exception as e:
            stats["errors"] += 1
            log(f"cash {route} {day}: unexpected {e!r}")
            continue
        blocks = 0
        now = int(time.time())
        part["cash"].setdefault(route, {})[day.isoformat()] = {"t": now, "r": rows}
        part["jobs"][key] = now
        stats["ok"] += 1
        if not rows:
            stats["empty"] += 1
    stats["requests"] = gf.requests


def scan_explore(cfg, part, jobs, deadline, stats):
    ec = cfg["explore"]
    ex = Explore(ec["minGapSeconds"], ec["maxGapSeconds"])
    queue = list(jobs)
    retried = set()
    fails = 0
    while queue:
        if time.time() > deadline:
            stats["stoppedFor"] = "time budget"
            break
        (_ti, _k, _age, day, key) = queue.pop(0)
        try:
            rows = ex.search(day)
        except ExploreError as e:
            fails += 1
            if e.retryable and key not in retried:
                retried.add(key)
                queue.append((_ti, _k, _age, day, key))
                stats["retried"] += 1
                time.sleep(10 + random.uniform(0, 10))
            else:
                stats["blocked" if e.blocked else "errors"] += 1
                log(f"explore {day}: {e}")
            if fails >= ec["stopAfterConsecutiveFailures"]:
                stats["stoppedFor"] = f"refused {fails}x in a row"
                break
            continue
        except Exception as e:
            fails += 1
            stats["errors"] += 1
            log(f"explore {day}: unexpected {e!r}")
            continue
        fails = 0
        now = int(time.time())
        part["explore"][day.isoformat()] = {"t": now, "r": rows}
        part["jobs"][key] = now
        stats["ok"] += 1
        stats["destinations"] += len(rows)
    stats["requests"] = ex.requests


def cmd_scan(args) -> int:
    cfg = load(args.config, None)
    state = load(os.path.join(args.data, "state.json"), {})
    part = {"shard": args.shard, "markets": None, "sched": {}, "jobs": {}, "health": {},
            "frontier": {}, "cash": {}, "explore": {}, "stats": {}}
    start = time.time()

    markets = state.get("markets") or {}
    if args.markets:
        markets = load(args.markets, markets)
    if not markets.get("routes") or time.time() - markets.get("t", 0) > MARKETS_MAX_AGE:
        try:
            fresh = Frontier(1, 2).markets()
            fresh["t"] = int(time.time())
            markets = fresh
            part["markets"] = fresh
            log(f"markets: {len(fresh['stations'])} stations")
        except Exception as e:
            log(f"markets: could not refresh ({e}); using {'cached' if markets.get('routes') else 'nothing'}")
    state["markets"] = markets
    if not markets.get("routes"):
        part["stats"]["fatal"] = "no Frontier route list"
        save(os.path.join(args.out, "part.json"), part)
        return 1

    routes = {r.strip().upper() for r in args.route.split(',') if r.strip()} if args.route else None
    fjobs, cjobs, ejobs = build_jobs(cfg, state, args.shard, args.shards, time.time(), routes)
    if args.limit:
        fjobs, cjobs, ejobs = fjobs[:args.limit], cjobs[:args.limit], ejobs[:args.limit]
    if args.only:
        fjobs = fjobs if args.only == "frontier" else []
        cjobs = cjobs if args.only == "cash" else []
        ejobs = ejobs if args.only == "explore" else []
    log(f"shard {args.shard}/{args.shards}: {len(fjobs)} Frontier, {len(cjobs)} cash, {len(ejobs)} explore jobs due")

    fstats = {"due": len(fjobs), "ok": 0, "gowild": 0, "noService": 0, "schedules": 0, "blocked": 0,
              "layout": 0, "errors": 0, "requests": 0, "stoppedFor": None}
    cstats = {"due": len(cjobs), "ok": 0, "empty": 0, "blocked": 0, "errors": 0, "requests": 0,
              "stoppedFor": None}
    estats = {"due": len(ejobs), "ok": 0, "destinations": 0, "retried": 0, "blocked": 0, "errors": 0,
              "requests": 0, "stoppedFor": None}

    def guarded(fn, stats, *a):
        try:
            fn(*a)
        except Exception:
            stats["stoppedFor"] = "crash"
            traceback.print_exc()

    t1 = threading.Thread(target=guarded, args=(scan_frontier, fstats, cfg, state, part, fjobs,
                                                start + cfg["frontier"]["maxMinutesPerRun"] * 60, fstats))
    t2 = threading.Thread(target=guarded, args=(scan_cash, cstats, cfg, part, cjobs,
                                                start + cfg["cash"]["maxMinutesPerRun"] * 60, cstats))
    t3 = threading.Thread(target=guarded, args=(scan_explore, estats, cfg, part, ejobs,
                                                start + cfg["explore"]["maxMinutesPerRun"] * 60, estats))
    for t in (t1, t2, t3):
        t.start()
    for t in (t1, t2, t3):
        t.join()

    part["stats"] = {"frontier": fstats, "cash": cstats, "explore": estats, "seconds": int(time.time() - start)}
    save(os.path.join(args.out, "part.json"), part)
    log("frontier", json.dumps(fstats))
    log("cash", json.dumps(cstats))
    log("explore", json.dumps(estats))
    return 0


# ---------------------------------------------------------------------- merge

def cmd_merge(args) -> int:
    cfg = load(args.config, None)
    state = load(os.path.join(args.data, "state.json"), {})
    frontier = load(os.path.join(args.data, "frontier.json"), {})
    cash = load(os.path.join(args.data, "cash.json"), {})
    history = load(os.path.join(args.data, "history.json"), {})
    explore = load(os.path.join(args.data, "explore.json"), {})
    now = int(time.time())
    today = local_today()
    obs_day = today.isoformat()

    parts = []
    for p in sorted(glob.glob(os.path.join(args.parts, "**", "part.json"), recursive=True)):
        parts.append(load(p, None))
    parts = [p for p in parts if p]
    log(f"merging {len(parts)} shard(s)")

    for key in ("sched", "jobs", "health"):
        state.setdefault(key, {})
    run = {"t": now, "shards": [], "frontier": {}, "cash": {}, "explore": {}}
    places = state.setdefault("places", {})
    for p in parts:
        if p.get("markets") and p["markets"].get("t", 0) > (state.get("markets") or {}).get("t", 0):
            state["markets"] = p["markets"]
        for key in ("sched", "jobs", "health"):
            state[key].update(p.get(key) or {})
        for route, days in (p.get("frontier") or {}).items():
            frontier.setdefault(route, {}).update(days)
        for route, days in (p.get("cash") or {}).items():
            cash.setdefault(route, {}).update(days)
            for iso, entry in days.items():
                prices = [r["price"] for r in entry.get("r", []) if r.get("price")]
                if prices:
                    hist = history.setdefault(route, [])
                    hist[:] = [h for h in hist if not (h[0] == obs_day and h[1] == iso)]
                    hist.append([obs_day, iso, min(prices)])
        for iso, entry in (p.get("explore") or {}).items():
            explore[iso] = entry
            for r in entry.get("r", []):
                pl = places.setdefault(r["code"], {})
                pl.update({k: r[k] for k in ("city", "country", "lat", "lon", "mid") if r.get(k) is not None})
            day_min = {}
            for r in entry.get("r", []):
                if r["code"] not in day_min or r["price"] < day_min[r["code"]]:
                    day_min[r["code"]] = r["price"]
            for code, price in day_min.items():
                route = f"{home_code(cfg)}-{code}"
                hist = history.setdefault(route, [])
                hist[:] = [h for h in hist if not (h[0] == obs_day and h[1] == iso)]
                hist.append([obs_day, iso, price])
        st = p.get("stats") or {}
        run["shards"].append(st)
        for src in ("frontier", "cash", "explore"):
            for k, v in (st.get(src) or {}).items():
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    run[src][k] = run[src].get(k, 0) + v
                elif v:
                    run[src].setdefault("notes", [])
                    if v not in run[src]["notes"]:
                        run[src]["notes"].append(v)

    # drop departed dates, stale job stamps and old history
    cutoff = today.isoformat()
    for table in (frontier, cash):
        for route in list(table):
            table[route] = {d: v for d, v in table[route].items() if d >= cutoff}
            if not table[route]:
                del table[route]
    explore = {d: v for d, v in explore.items() if d >= cutoff}
    state["jobs"] = {k: v for k, v in state["jobs"].items() if k.rsplit("|", 1)[-1] >= cutoff}
    oldest = (today - timedelta(days=cfg.get("historyDays", 60))).isoformat()
    for route in list(history):
        history[route] = [h for h in history[route] if h[0] >= oldest][-1500:]
        if not history[route]:
            del history[route]

    if parts:  # a publish-only merge isn't a run
        state.setdefault("runs", []).append(run)
        state["runs"] = state["runs"][-40:]
    last_run = state["runs"][-1] if state.get("runs") else run

    save(os.path.join(args.data, "state.json"), state)
    save(os.path.join(args.data, "frontier.json"), frontier)
    save(os.path.join(args.data, "cash.json"), cash)
    save(os.path.join(args.data, "history.json"), history)
    save(os.path.join(args.data, "explore.json"), explore)
    airports = refresh_airports(state, cfg, explore)
    save(os.path.join(args.data, "state.json"), state)

    # ---- what the site reads
    typical = {}
    for route, hist in history.items():
        mins = [h[2] for h in hist]
        if len(mins) >= 8:
            q = statistics.quantiles(mins, n=4)
            typical[route] = {"lo": round(q[0]), "mid": round(statistics.median(mins)), "hi": round(q[2]), "n": len(mins)}

    markets = state.get("markets") or {}
    used = {cfg["homeAirports"][0]}
    for route in list(frontier) + list(cash):
        used.update(route.split("-"))
    stations = {c: s for c, s in (markets.get("stations") or {}).items() if c in used}

    last_ok = {}
    for r in reversed(state["runs"]):
        for src in ("frontier", "cash", "explore"):
            if src not in last_ok and r.get(src, {}).get("ok"):
                last_ok[src] = r["t"]

    meta = {
        "generated": now if parts or not state.get("runs") else last_run["t"],  # when the data was gathered
        "published": now,
        "homes": cfg["homeAirports"],
        "homeCode": home_code(cfg),
        "homeLabel": cfg.get("homeLabel", ""),
        "stations": stations,
        "typical": typical,
        "health": {r: {"nonstop": h.get("nonstop", False)} for r, h in state["health"].items()
                   if h.get("seen")},
        "lastRun": last_run,
        "lastOk": last_ok,
        "runs": [{"t": r["t"], "f": r.get("frontier", {}).get("ok", 0), "fb": r.get("frontier", {}).get("blocked", 0),
                  "c": r.get("cash", {}).get("ok", 0), "cb": r.get("cash", {}).get("blocked", 0),
                  "e": r.get("explore", {}).get("ok", 0)}
                 for r in state["runs"][-16:]],
    }
    # Explore, compacted: per date, [code, price, airline, stops, minutes]
    exp_site = {"t": {d: v["t"] for d, v in explore.items()},
                "d": {d: [[r["code"], r["price"], r["airline"], r["stops"], r["dur"]] for r in v.get("r", [])]
                      for d, v in explore.items()}}
    save(os.path.join(args.site, "meta.json"), meta)
    save(os.path.join(args.site, "frontier.json"), frontier)
    save(os.path.join(args.site, "cash.json"), cash)
    save(os.path.join(args.site, "explore.json"), exp_site)
    save(os.path.join(args.site, "places.json"), build_places(cfg, state, airports))
    sizes = {n: os.path.getsize(os.path.join(args.site, n)) for n in ("meta.json", "frontier.json", "cash.json", "explore.json", "places.json")}
    log("site data", sizes)
    log("run", json.dumps({"frontier": run["frontier"], "cash": run["cash"], "explore": run["explore"]}))
    return 0


AIRPORTS_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
COUNTRIES_URL = "https://davidmegginson.github.io/ourairports-data/countries.csv"
REGIONS_URL = "https://davidmegginson.github.io/ourairports-data/regions.csv"


def refresh_airports(state: dict, cfg: dict, explore: dict) -> dict:
    """Coordinates and names for every airport the site mentions, from OurAirports (public domain)."""
    import csv
    import io
    import urllib.request

    cache = state.setdefault("airports", {"t": 0, "a": {}})
    codes = set(cfg["homeAirports"])
    codes.update((state.get("markets") or {}).get("stations", {}).keys())
    for v in explore.values():
        codes.update(r["code"] for r in v.get("r", []))
    missing = codes - set(cache["a"])
    if not missing and time.time() - cache["t"] < 30 * 86400:
        return cache["a"]
    try:
        def get(url):
            req = urllib.request.Request(url, headers={"User-Agent": "gotta-blast (github.com/ovalordie/gotta-blast)"})
            return urllib.request.urlopen(req, timeout=60).read().decode("utf-8")
        countries = {r["code"]: r["name"] for r in csv.DictReader(io.StringIO(get(COUNTRIES_URL)))}
        regions = {r["code"]: r["name"] for r in csv.DictReader(io.StringIO(get(REGIONS_URL)))}
        out = dict(cache["a"])
        for r in csv.DictReader(io.StringIO(get(AIRPORTS_URL))):
            code = r.get("iata_code")
            if code in codes:
                out[code] = {"name": r["name"], "city": r["municipality"], "country": r["iso_country"],
                             "countryName": countries.get(r["iso_country"], r["iso_country"]),
                             "region": r["iso_region"].split("-")[-1], "regionName": regions.get(r["iso_region"], ""),
                             "lat": round(float(r["latitude_deg"]), 4), "lon": round(float(r["longitude_deg"]), 4)}
        cache.update({"t": int(time.time()), "a": out})
        log(f"airports: {len(out)} known, {len(codes - set(out))} without coordinates")
    except Exception as e:
        log(f"airports: refresh failed ({e})")
    return cache["a"]


def build_places(cfg: dict, state: dict, airports: dict) -> dict:
    """One record per airport the site can show: label, region, coordinates."""
    stations = (state.get("markets") or {}).get("stations", {})
    explored = state.get("places", {})
    out = {}
    for code in set(airports) | set(stations) | set(explored):
        a, s, e = airports.get(code, {}), stations.get(code, {}), explored.get(code, {})
        country = a.get("country") or s.get("country") or ""
        domestic = country in ("US", "PR", "VI")
        rec = {
            "city": s.get("city") or a.get("city") or e.get("city") or code,
            "state": (country if country != "US" else (s.get("state") or a.get("region") or "")) if domestic else "",
            "country": country,
            "countryName": a.get("countryName") or s.get("countryName") or e.get("country") or "",
            "domestic": domestic,
            "lat": a.get("lat", e.get("lat")),
            "lon": a.get("lon", e.get("lon")),
            "frontier": code in stations,
        }
        if e.get("mid"):
            rec["mid"] = e["mid"]
            if e.get("city") and not s:
                rec["metro"] = e["city"]  # Explore's name for the city this airport serves
        out[code] = rec
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="scraper.run")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("scan")
    s.add_argument("--config", default="config.json")
    s.add_argument("--data", default="data")
    s.add_argument("--out", default="parts/0")
    s.add_argument("--shard", type=int, default=0)
    s.add_argument("--shards", type=int, default=1)
    s.add_argument("--only", choices=["frontier", "cash", "explore"])
    s.add_argument("--route", help="scan just these routes, comma separated, e.g. ORD-DEN,CHI-DEN")
    s.add_argument("--limit", type=int, default=0, help="cap jobs per source (testing)")
    s.add_argument("--markets", help="use this markets JSON instead of fetching")

    m = sub.add_parser("merge")
    m.add_argument("--config", default="config.json")
    m.add_argument("--data", default="data")
    m.add_argument("--parts", default="parts")
    m.add_argument("--site", default="site/data")

    args = ap.parse_args(argv)
    return cmd_scan(args) if args.cmd == "scan" else cmd_merge(args)


if __name__ == "__main__":
    sys.exit(main())
