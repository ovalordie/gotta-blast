"""Cash fares on every airline, from Google Flights.

Fetching and parsing come from the fast-flights library (MIT). The one thing added here is the
query: Google Flights accepts several origin airports in one search, which fast-flights' query
builder does not expose, so Chicago (ORD + MDW) costs one search instead of two.
"""
from __future__ import annotations

import base64
import json
import random
import time
from datetime import date

URL = "https://www.google.com/travel/flights"


class CashError(Exception):
    def __init__(self, msg: str, blocked: bool = False):
        super().__init__(msg)
        self.blocked = blocked


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _len_field(field: int, payload: bytes) -> bytes:
    return _varint((field << 3) | 2) + _varint(len(payload)) + payload


def build_tfs(origins: list[str], dests: list[str], d: date) -> str:
    """One-way, one adult, economy. Repeated airports in fields 13/14 search them together."""
    from fast_flights.pb.flights_pb2 import Airport, Info, Passenger, Seat, Trip

    fd = _len_field(2, d.isoformat().encode())
    for code in origins:
        fd += _len_field(13, Airport(airport=code).SerializeToString())
    for code in dests:
        fd += _len_field(14, Airport(airport=code).SerializeToString())
    info = Info(seat=Seat.ECONOMY, passengers=[Passenger.ADULT], trip=Trip.ONE_WAY)
    raw = _len_field(3, fd) + info.SerializeToString()
    return base64.b64encode(raw).decode()


def google_link(origins: list[str], dests: list[str], d: date) -> str:
    return f"{URL}/search?tfs={build_tfs(origins, dests, d)}&hl=en-US&curr=USD"


class GoogleFlights:
    def __init__(self, min_gap: float = 2.0, max_gap: float = 4.0, sleep=time.sleep):
        self.min_gap, self.max_gap = min_gap, max_gap
        self._sleep = sleep
        self._client = None
        self._last = 0.0
        self.requests = 0

    def reset(self) -> None:
        self._client = None

    def _fetch(self, params: dict) -> str:
        from primp import Client

        wait = self._last + random.uniform(self.min_gap, self.max_gap) - time.time()
        if wait > 0:
            self._sleep(wait)
        if self._client is None:
            self._client = Client(impersonate="chrome_145", impersonate_os="macos",
                                  referer=True, cookie_store=True)
            try:  # a first visit collects Google's cookies; searches without them come back bare
                self._client.get(URL, params={"hl": "en-US", "curr": "USD"}, timeout=30)
                time.sleep(random.uniform(1.0, 2.0))
            except Exception:
                pass
        try:
            r = self._client.get(URL, params=params, timeout=40)
        except Exception as e:
            raise CashError(f"network error: {e}") from None
        finally:
            self._last = time.time()
            self.requests += 1
        status = getattr(r, "status_code", 200)
        text = r.text or ""
        final = str(getattr(r, "url", ""))
        if status == 429 or "/sorry/" in final or "unusual traffic" in text[:20000].lower():
            raise CashError("Google rate limit", blocked=True)
        if "consent.google" in final:
            raise CashError("Google consent page", blocked=True)
        if status != 200:
            raise CashError(f"HTTP {status}", blocked=status in (403, 429))
        return text

    def search(self, origins: list[str], dests: list[str], d: date, keep: int = 8) -> list[dict]:
        params = {"tfs": build_tfs(origins, dests, d), "hl": "en-US", "curr": "USD"}
        for attempt in (1, 2):
            page = self._fetch(params)
            try:
                res = parse_page(page)
            except NoScript:
                if attempt == 1:
                    continue  # same client, now holding cookies
                raise CashError("no results script on the page (blocked or redesigned)", blocked=True) from None
            except Exception as e:
                raise CashError(f"parse failed: {e}") from None
            if not res and attempt == 1:
                continue  # an empty answer is often a bare first response; ask once more
            return normalize(res, keep)
        return []


class NoScript(Exception):
    pass


def _when(day, tm) -> str:
    y, m, dd = (list(day or []) + [0, 0, 0])[:3]
    hh, mm = (list(tm or []) + [None, None])[:2]
    if not (y and m and dd):
        raise ValueError("no date")
    return f"{int(y):04d}-{int(m):02d}-{int(dd):02d}T{int(hh or 0):02d}:{int(mm or 0):02d}"


def parse_page(page: str) -> list[dict]:
    """Itineraries from Google's results payload. Tolerant: an itinerary with a field missing is
    skipped rather than failing the whole page (fast-flights' parser gives up on the first one)."""
    from selectolax.lexbor import LexborHTMLParser

    node = LexborHTMLParser(page).css_first(r"script.ds\:1")
    if node is None:
        raise NoScript()
    data = node.text().split("data:", 1)[1].rsplit(",", 1)[0]
    if data.endswith("errorHasStatus: true"):
        return []
    payload = json.loads(data)
    out = []
    for idx in (2, 3):  # 2: Google's "top" flights, 3: everything else
        block = payload[idx] if len(payload) > idx else None
        items = block[0] if isinstance(block, list) and block and isinstance(block[0], list) else []
        for k in items:
            try:
                f = k[0]
                price = k[1][0][1]
                if not isinstance(price, (int, float)) or not 5 <= price <= 50000:
                    continue
                legs = []
                for sf in f[2]:
                    info = sf[22] if len(sf) > 22 else None
                    fn = f"{info[0]} {info[1]}" if isinstance(info, list) and len(info) >= 2 and info[0] and info[1] else ""
                    if not (isinstance(sf[3], str) and len(sf[3]) == 3 and isinstance(sf[6], str) and len(sf[6]) == 3):
                        raise ValueError("airport")
                    legs.append({"from": sf[3], "to": sf[6], "dep": _when(sf[20], sf[8]), "arr": _when(sf[21], sf[10]),
                                 "dur": int(sf[11] or 0), "fn": fn})
                if legs:
                    out.append({"price": int(price), "type": f[0],
                                "airlines": [a for a in (f[1] or []) if isinstance(a, str)], "legs": legs})
            except (IndexError, TypeError, ValueError, KeyError):
                continue
    return out


def _gap_minutes(a: str, b: str) -> int:
    from datetime import datetime

    return int((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() // 60)


def normalize(results: list[dict], keep: int) -> list[dict]:
    rows = []
    for r in results:
        legs = r["legs"]
        total = 0
        for j, leg in enumerate(legs):
            if j:
                total += max(0, _gap_minutes(legs[j - 1]["arr"], leg["dep"]))
            total += leg["dur"]
        code = r["type"] if isinstance(r["type"], str) and len(r["type"]) == 2 else ""
        rows.append({
            "price": r["price"], "code": code, "airlines": r["airlines"],
            "from": legs[0]["from"], "to": legs[-1]["to"], "dep": legs[0]["dep"], "arr": legs[-1]["arr"],
            "dur": total, "stops": len(legs) - 1, "legs": legs,
        })
    rows.sort(key=lambda x: (x["price"], x["dur"]))
    # Keep the cheapest few, plus the cheapest nonstop and the cheapest per airline,
    # so a route never loses its best option to a pile of near-identical connections.
    keepers, seen = [], set()

    def add(row):
        key = (row["dep"], row["code"], row["price"])
        if key not in seen:
            seen.add(key)
            keepers.append(row)

    for row in rows[:keep]:
        add(row)
    nonstop = next((r for r in rows if r["stops"] == 0), None)
    if nonstop:
        add(nonstop)
    by_airline = {}
    for row in rows:
        by_airline.setdefault(row["code"] or ",".join(row["airlines"]), row)
    for row in by_airline.values():
        add(row)
    keepers.sort(key=lambda x: (x["price"], x["dur"]))
    return keepers
