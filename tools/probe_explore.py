"""One-off check that Google Explore answers from a GitHub runner, and what it returns for Chicago."""
import json
import sys
import time
from datetime import date, timedelta

from fli.models import ExplorePlace, ExploreRegion, ExploreSearchFilters
from fli.models.google_flights.base import TripType
from fli.search import SearchExplore

CHICAGO = ExplorePlace(mid="/m/01_d4", type_code=4)


def run(d, trip=TripType.ONE_WAY, nights=None):
    kw = dict(origin=CHICAGO, destination=ExploreRegion.ANYWHERE, departure_date=d.isoformat(), trip_type=trip)
    if nights is not None:
        kw["trip_length_window"] = [4, 23, nights, nights]
    t = time.time()
    try:
        res = SearchExplore().search(ExploreSearchFilters(**kw), currency="USD", language="en-US", country="US")
    except Exception as e:
        print(d, trip, nights, "ERROR", type(e).__name__, str(e)[:200])
        return None
    priced = [x for x in res.destinations if x.price is not None]
    print(d, trip.name, nights, f"{time.time()-t:.1f}s", "destinations", len(res.destinations), "priced", len(priced))
    for x in sorted(priced, key=lambda x: x.price)[:12]:
        print("   ", x.destination_airport, x.name, x.country, x.price, x.airline_name, x.stops, x.duration_minutes,
              x.departure_date, x.arrival_date, round(x.latitude or 0, 2), round(x.longitude or 0, 2), bool(x.hero_image_url))
    return res


today = date.today()
out = {}
for k in (3, 20, 60):
    r = run(today + timedelta(days=k))
    if r:
        out[k] = [x.model_dump(exclude={"booking_token"}) for x in r.destinations]
    time.sleep(3)
run(today + timedelta(days=20), TripType.ROUND_TRIP, 3)
json.dump(out, open("explore_probe.json", "w"), default=str)
print("codes seen:", sorted({d["destination_airport"] for v in out.values() for d in v if d.get("destination_airport")}))
