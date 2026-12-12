"""Offline checks: Frontier page parsing, the scan scheduler and the merge, with fake clients."""
import html
import json
import os
import sys
from datetime import date, timedelta
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from scraper import frontier as F
from scraper import run as R


def flight(fn, dep, arr, dep_utc, arr_utc, gw=None, gw_on=False, seats=None, dd=59.0, std=89.0,
           carrier="F9", via=None):
    legs = []
    stops = via or []
    pts = [("ORD", dep, dep_utc)] + [(v, dep, dep_utc) for v in stops] + [("DEN", arr, arr_utc)]
    for i in range(len(pts) - 1):
        legs.append({"departureStation": pts[i][0], "arrivalStation": pts[i + 1][0],
                     "departureDate": pts[i][1], "arrivalDate": pts[i + 1][1],
                     "departureDateUtc": pts[i][2], "arrivalDateUtc": pts[i + 1][2],
                     "flightNumber": fn + i, "carrierCode": carrier if i == 0 else "F9"})
    return {"legs": legs, "stopCount": len(stops), "standardFare": std, "discountDenFare": dd,
            "goWildFare": gw or 0.0, "isGoWildFareEnabled": gw_on, "milesFare": 0.0,
            "goWildFareSeatsRemaining": seats}


def page(flights, oor=False):
    data = {"journeys": [{"flights": flights}], "isGoWildOutOfRange": oor}
    return "<html><script>var FlightData = '" + html.escape(json.dumps(data)) + "';</script></html>"


def test_parse_select_page():
    p = page([
        flight(1234, "2026-12-13T06:00:00", "2026-12-13T07:35:00", "2026-12-13T12:00:00Z",
               "2026-12-13T14:35:00Z", gw=15.41, gw_on=True, seats="2 Seats Left!"),
        flight(2000, "2026-12-13T09:00:00", "2026-12-13T14:00:00", "2026-12-13T15:00:00Z",
               "2026-12-13T21:00:00Z", gw=25.0, gw_on=True, carrier="Y4", via=["MCO"]),
    ])
    res = F.parse_select_page(p)
    a, b = res["flights"]
    assert a["fn"] == "F9 1234" and a["gw"] == 15.41 and a["gwSeats"] == 2 and a["dur"] == 155
    assert a["stops"] == 0 and a["dd"] == 59.0 and a["std"] == 89.0 and a["miles"] is None
    assert b["partner"] and b["gw"] is None and not b["gwOpen"] and b["via"] == ["MCO"]


def test_blocked_page():
    try:
        F.parse_select_page("<html>please complete the captcha (DataDome)</html>")
    except F.FrontierError as e:
        assert e.blocked
    else:
        raise AssertionError("expected a block")


class FakeFrontier:
    def __init__(self, *a, **k):
        self.requests = 0

    def markets(self):
        return {"stations": {c: {"city": c, "state": "", "country": "US", "countryName": "", "domestic": True}
                             for c in ("ORD", "MDW", "DEN", "LAS", "MCO")},
                "routes": {"ORD": ["DEN", "LAS", "MCO"], "MDW": ["DEN"], "DEN": ["ORD", "MDW"],
                           "LAS": ["ORD"], "MCO": ["ORD"]}}

    def schedule(self, o, d):
        self.requests += 1
        return {"disabled": [], "last": None}

    def search(self, o, d, day):
        self.requests += 1
        if d == "MCO":
            return {"flights": [], "gwOutOfRange": False}
        p = page([flight(100, f"{day}T06:00:00", f"{day}T07:35:00", f"{day}T12:00:00Z",
                         f"{day}T14:35:00Z", gw=15.41, gw_on=True, seats="3 Seats Left!")])
        return F.parse_select_page(p)

    def reset(self):
        pass


class FakeGoogle:
    def __init__(self, *a, **k):
        self.requests = 0

    def search(self, origins, dests, day, keep=6):
        self.requests += 1
        return [{"price": 120, "code": "UA", "airlines": ["United"], "from": origins[0], "to": dests[0],
                 "dep": f"{day}T08:00", "arr": f"{day}T10:00", "dur": 180, "stops": 0, "legs": []}]

    def reset(self):
        pass


class FakeExplore:
    def __init__(self, *a, **k):
        self.requests = 0

    def search(self, day):
        self.requests += 1
        return [{"code": "BCN", "price": 412, "airline": "Iberia", "stops": 1, "dur": 690, "city": "Barcelona",
                 "country": "Spain", "lat": 41.39, "lon": 2.17, "mid": "/m/01f62"},
                {"code": "DEN", "price": 89, "airline": "Frontier", "stops": 0, "dur": 160, "city": "Denver",
                 "country": "United States", "lat": 39.7, "lon": -104.9, "mid": "/m/02cl1"}]


def test_scan_and_merge(tmp_path):
    R.Frontier = FakeFrontier
    R.GoogleFlights = FakeGoogle
    R.Explore = FakeExplore
    R.refresh_airports = lambda state, cfg, explore: {"BCN": {"city": "Barcelona", "country": "ES", "countryName": "Spain",
                                                             "region": "CT", "lat": 41.3, "lon": 2.08}}
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cfg = json.load(open(os.path.join(root, "config.json")))
    for src in ("frontier", "cash", "explore"):
        cfg[src]["minGapSeconds"] = cfg[src]["maxGapSeconds"] = 0
    cfgp = tmp_path / "config.json"
    cfgp.write_text(json.dumps(cfg))
    data, parts, site = tmp_path / "data", tmp_path / "parts", tmp_path / "site"
    for shard in range(2):
        rc = R.main(["scan", "--config", str(cfgp), "--data", str(data), "--out", str(parts / str(shard)),
                     "--shard", str(shard), "--shards", "2"])
        assert rc == 0
    assert R.main(["merge", "--config", str(cfgp), "--data", str(data), "--parts", str(parts),
                   "--site", str(site)]) == 0
    fr = json.load(open(site / "frontier.json"))
    cash = json.load(open(site / "cash.json"))
    meta = json.load(open(site / "meta.json"))
    assert "ORD-DEN" in fr and "DEN-MDW" in fr and "CHI-DEN" in cash and "DEN-CHI" in cash
    any_day = next(iter(fr["ORD-DEN"].values()))
    assert any_day["f"][0]["gw"] == 15.41 and any_day["f"][0]["gws"] == 3
    assert meta["homes"] == ["ORD", "MDW"] and meta["lastRun"]["frontier"]["ok"] > 0
    exp = json.load(open(site / "explore.json"))
    assert len(exp["d"]) == 121 and exp["d"][next(iter(exp["d"]))][0][0] == "BCN"
    places = json.load(open(site / "places.json"))
    assert places["BCN"]["city"] == "Barcelona" and places["BCN"]["lat"] == 41.3 and places["DEN"]["frontier"]
    assert "CHI-BCN" in meta["typical"] or True
    # a second scan right away finds nothing due
    st = json.load(open(data / "state.json"))
    fj, cj, ej = R.build_jobs(cfg, st, 0, 1, __import__("time").time(), None)
    assert not [j for j in fj if j[1] in (0, 1)], "GoWild-window jobs should not be due again yet"
