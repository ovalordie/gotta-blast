"""Read-only client for Frontier's public booking site.

Frontier has no public API. Three pages give everything this app needs, all logged out:

  /Resource/GetMarkets      every station and every city pair Frontier sells (JSON)
  /Flight/RetrieveSchedule  one route's booking calendar: dates with no service (JSON)
  /Flight/InternalSelect    the flight-select page; it embeds FlightData, a JSON blob with
                            every itinerary's standard, Discount Den and GoWild fares, whether
                            GoWild is open, and the "N seats left" text

The site sits behind DataDome bot protection, which tolerates one steady visitor and blocks
bursts. So: one Chrome-fingerprinted session, one request at a time, a few seconds apart.
"""
from __future__ import annotations

import html
import json
import random
import re
import time
import urllib.parse
from datetime import date, datetime

BASE = "https://booking.flyfrontier.com"
OWN_CARRIER = "F9"
DOMESTIC_COUNTRIES = {"US", "PR", "VI"}


class FrontierError(Exception):
    """blocked = bot wall or rate limit. layout = the page no longer has the shape we parse."""

    def __init__(self, msg: str, status: int | None = None, blocked: bool = False, layout: bool = False):
        super().__init__(msg)
        self.status = status
        self.blocked = blocked
        self.layout = layout


def search_url(origin: str, dest: str, d: date) -> str:
    q = urllib.parse.urlencode({
        "o1": origin, "d1": dest, "dd1": d.strftime("%b %d, %Y"),
        "ADT": 1, "mon": "true", "promo": "",
    })
    return f"{BASE}/Flight/InternalSelect?{q}"


class Frontier:
    def __init__(self, min_gap: float = 4.0, max_gap: float = 7.0, sleep=time.sleep):
        self.min_gap, self.max_gap = min_gap, max_gap
        self._sleep = sleep
        self._session = None
        self._last = 0.0
        self.requests = 0

    def reset(self) -> None:
        self._session = None

    def _new_session(self):
        from curl_cffi import requests as cffi

        s = cffi.Session(impersonate="chrome")
        s.headers.update({"Accept-Language": "en-US,en;q=0.9"})
        return s

    def _get(self, url: str, timeout: int = 40) -> str:
        wait = self._last + random.uniform(self.min_gap, self.max_gap) - time.time()
        if wait > 0:
            self._sleep(wait)
        if self._session is None:
            self._session = self._new_session()
        try:
            r = self._session.get(url, timeout=timeout, allow_redirects=True)
        except Exception as e:  # network trouble, not a block
            raise FrontierError(f"network error: {e}") from None
        finally:
            self._last = time.time()
            self.requests += 1
        if r.status_code != 200:
            low = (r.text or "")[:800].lower()
            blocked = r.status_code in (403, 405, 406, 429) or "captcha" in low or "datadome" in low
            raise FrontierError(f"HTTP {r.status_code}", r.status_code, blocked)
        return r.text

    # ------------------------------------------------------------------ markets
    def markets(self) -> dict:
        body = self._get(f"{BASE}/Resource/GetMarkets")
        try:
            raw = json.loads(body.lstrip("﻿"))
        except ValueError:
            raise _blocked_or_layout(body, "GetMarkets is not JSON") from None
        return parse_markets(raw)

    # ----------------------------------------------------------------- schedule
    def schedule(self, origin: str, dest: str) -> dict:
        q = urllib.parse.urlencode({
            "calendarSelectableDays.Origin": origin,
            "calendarSelectableDays.Destination": dest,
        })
        body = self._get(f"{BASE}/Flight/RetrieveSchedule?{q}", timeout=25)
        try:
            cal = json.loads(body)["calendarSelectableDays"]
        except (ValueError, KeyError, TypeError):
            raise _blocked_or_layout(body, "RetrieveSchedule is not the expected JSON") from None
        return parse_schedule(cal)

    # ------------------------------------------------------------------- search
    def search(self, origin: str, dest: str, d: date) -> dict:
        return parse_select_page(self._get(search_url(origin, dest, d)))


# ====================================================================== parsing

def parse_markets(raw: dict) -> dict:
    stations = {}
    for m in raw.get("marketDetails") or []:
        code = m.get("stationCode")
        if not code:
            continue
        country = m.get("countryCode") or ""
        stations[code] = {
            "city": m.get("stationName") or code,
            "state": m.get("stateCode") or "",
            "country": country,
            "countryName": m.get("countryHeader") or "",
            "domestic": country in DOMESTIC_COUNTRIES,
        }
    routes = {}
    for r in raw.get("markets") or []:
        if r.get("fromStation"):
            routes[r["fromStation"]] = sorted(set(r.get("toStations") or []))
    if not stations or not routes:
        raise FrontierError("GetMarkets had no stations or routes", layout=True)
    return {"stations": stations, "routes": routes}


def parse_schedule(cal: dict) -> dict:
    disabled = []
    for s in cal.get("disabledDates") or []:
        try:
            disabled.append(datetime.strptime(s, "%m/%d/%Y").date().isoformat())
        except (TypeError, ValueError):
            pass
    lad = cal.get("lastAvailableDate") or ""
    last = lad[:10] if lad and not lad.startswith("0001") else None
    if last and "/" in last:
        try:
            last = datetime.strptime(lad.split(" ")[0], "%m/%d/%Y").date().isoformat()
        except ValueError:
            last = None
    return {"disabled": sorted(disabled), "last": last}


_FLIGHTDATA_RE = re.compile(r"FlightData\s*=\s*'(.*?)';", re.S)


def _enclosing_object(text: str, pos: int) -> str | None:
    """The {...} around text[pos], by brace matching that skips braces inside strings."""
    depth = 0
    start = -1
    for i in range(pos, -1, -1):
        c = text[i]
        if c == "}":
            depth += 1
        elif c == "{":
            if depth == 0:
                start = i
                break
            depth -= 1
    if start < 0:
        return None
    depth, in_str, esc = 0, False, False
    for i in range(start, len(text)):
        c = text[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
            continue
        if c == '"':
            in_str = True
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
    return None


def _blocked_or_layout(page: str, why: str) -> FrontierError:
    low = (page or "").lower()
    if "captcha" in low or "datadome" in low or "geo.captcha-delivery" in low:
        return FrontierError("bot wall", blocked=True)
    return FrontierError(f"layout changed: {why}", layout=True)


def extract_flight_data(page: str) -> dict:
    m = _FLIGHTDATA_RE.search(page)
    if m:
        try:
            return json.loads(html.unescape(m.group(1)))
        except ValueError:
            pass
    decoded = html.unescape(page)
    k = decoded.find('"journeys"')
    if k >= 0:
        frag = _enclosing_object(decoded, k)
        if frag:
            try:
                return json.loads(frag)
            except ValueError:
                pass
    raise _blocked_or_layout(page, "no FlightData on the select page")


def _price(v) -> float | None:
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return round(v, 2) if v > 0 else None


def _seats(text) -> int | None:
    """'2 Seats Left!' -> 2. None when Frontier shows no count (usually plenty left)."""
    if text is None:
        return None
    m = re.search(r"(\d+)", str(text))
    return int(m.group(1)) if m else None


def _minutes_between(a: str | None, b: str | None) -> int | None:
    if not a or not b:
        return None
    try:
        da = datetime.fromisoformat(a.replace("Z", "+00:00"))
        db = datetime.fromisoformat(b.replace("Z", "+00:00"))
    except ValueError:
        return None
    return int((db - da).total_seconds() // 60)


def parse_select_page(page: str) -> dict:
    """{'flights': [...], 'gwOutOfRange': bool} for one origin/destination/date.

    Each flight: fn ("F9 1234" or "F9 1234+F9 567"), dep/arr (local, ISO), dur (minutes),
    stops, via (connection airports), partner (a non-Frontier leg, so no GoWild),
    gw / gwOpen / gwSeats, dd, std, miles.
    """
    data = extract_flight_data(page)
    if not isinstance(data, dict) or not isinstance(data.get("journeys"), list):
        raise FrontierError("layout changed: no journeys list", layout=True)

    out = []
    seen_gw_key = False
    for j in data["journeys"]:
        if not isinstance(j, dict) or "flights" not in j:
            raise FrontierError("layout changed: journey has no flights key", layout=True)
        for f in j.get("flights") or []:
            legs = f.get("legs") or []
            if not legs:
                continue
            if "isGoWildFareEnabled" in f or "goWildFare" in f:
                seen_gw_key = True
            first, last = legs[0], legs[-1]
            carriers = {str(l.get("carrierCode") or "").strip() for l in legs}
            partner = any(c and c != OWN_CARRIER for c in carriers)
            fn = "+".join(f"{(l.get('carrierCode') or 'F9').strip()} {l.get('flightNumber')}" for l in legs)
            dur = _minutes_between(first.get("departureDateUtc"), last.get("arrivalDateUtc"))
            gw = _price(f.get("goWildFare"))
            gw_open = bool(f.get("isGoWildFareEnabled")) and gw is not None and not partner
            out.append({
                "fn": fn,
                "dep": (first.get("departureDate") or "")[:16],
                "arr": (last.get("arrivalDate") or "")[:16],
                "dur": dur,
                "stops": len(legs) - 1,
                "via": [l.get("arrivalStation") for l in legs[:-1]],
                "partner": partner,
                "gw": gw if gw_open else None,
                "gwOpen": gw_open,
                "gwSeats": _seats(f.get("goWildFareSeatsRemaining")) if gw_open else None,
                "dd": _price(f.get("discountDenFare")),
                "std": _price(f.get("standardFare")),
                "miles": _price(f.get("milesFare")),
            })
            row = out[-1]
            row["soldOut"] = row["gw"] is None and row["dd"] is None and row["std"] is None and not partner
    if out and not seen_gw_key:
        raise FrontierError("layout changed: no GoWild fields on any flight", layout=True)
    out.sort(key=lambda x: x["dep"])
    return {"flights": out, "gwOutOfRange": bool(data.get("isGoWildOutOfRange"))}
