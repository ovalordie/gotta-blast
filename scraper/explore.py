"""Cheapest one-way fare from Chicago to everywhere, per departure date (Google Flights Explore).

One request answers "where can I go on this date, and for how much" for about 90 destination
cities at once, through the fli library (MIT). Explore refuses a share of requests at random
(Google's error 13); fli retries a few times and this module retries the date once more later.
"""
from __future__ import annotations

import random
import time
from datetime import date

CHICAGO_MID = "/m/01_d4"  # Chicago as a city: every Chicago airport


class ExploreError(Exception):
    def __init__(self, msg: str, retryable: bool = False, blocked: bool = False):
        super().__init__(msg)
        self.retryable = retryable
        self.blocked = blocked


class Explore:
    def __init__(self, min_gap: float = 3.0, max_gap: float = 6.0, origin_mid: str = CHICAGO_MID, sleep=time.sleep):
        self.min_gap, self.max_gap = min_gap, max_gap
        self.origin_mid = origin_mid
        self._sleep = sleep
        self._last = 0.0
        self.requests = 0
        self._search = None

    def reset(self) -> None:
        self._search = None

    def search(self, d: date) -> list[dict]:
        from fli.models import ExplorePlace, ExploreRegion, ExploreSearchFilters
        from fli.models.google_flights.base import TripType
        from fli.search import SearchExplore
        from fli.search.exceptions import SearchParseError, SearchRejectedError

        wait = self._last + random.uniform(self.min_gap, self.max_gap) - time.time()
        if wait > 0:
            self._sleep(wait)
        if self._search is None:
            self._search = SearchExplore()
        filters = ExploreSearchFilters(
            origin=ExplorePlace(mid=self.origin_mid, type_code=4),
            destination=ExploreRegion.ANYWHERE,
            departure_date=d.isoformat(),
            trip_type=TripType.ONE_WAY,
        )
        try:
            res = self._search.search(filters, currency="USD", language="en-US", country="US")
        except SearchRejectedError as e:
            raise ExploreError(f"refused: {e}", retryable=bool(getattr(e, "retryable", False))) from None
        except SearchParseError as e:
            raise ExploreError(f"no destination records: {e}", blocked=True) from None
        except Exception as e:
            raise ExploreError(f"{type(e).__name__}: {e}") from None
        finally:
            self._last = time.time()
            self.requests += 1
        return normalize(res.destinations)


def normalize(destinations) -> list[dict]:
    out = []
    for x in destinations:
        if x.price is None or not x.destination_airport:
            continue
        out.append({
            "code": x.destination_airport,
            "price": int(round(x.price)),
            "airline": x.airline_name or x.airline or "",
            "stops": x.stops,
            "dur": x.duration_minutes,
            "city": x.name,
            "country": x.country or "",
            "lat": round(x.latitude, 4) if x.latitude is not None else None,
            "lon": round(x.longitude, 4) if x.longitude is not None else None,
            "mid": x.mid,
        })
    return out
