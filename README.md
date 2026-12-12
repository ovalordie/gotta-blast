# Gotta Blast

A private flight finder for Chicago (ORD + MDW): Frontier GoWild seats, every other airline's cash
fares, and points estimates, refreshed through the day for free.

**How it stays free:** GitHub Actions does the scanning on a schedule and GitHub Pages hosts the
site. The repo is public because that is what makes both free with no minute limits.

## What runs when

`.github/workflows/scan.yml` runs about every two hours, plus just after midnight Chicago time,
when Frontier opens next-day domestic GoWild seats. Each run:

1. Starts three scanners on three separate runners (three IP addresses), each taking a third of
   the routes.
2. **Frontier**: reads the flight-select page on flyfrontier.com, which embeds every itinerary's
   GoWild fare, "N seats left", Discount Den and standard fares. One request at a time, 4 to 7
   seconds apart, because the site is behind bot protection.
3. **Other airlines**: one Google Flights search per destination and date, with ORD and MDW
   searched together.
4. Merges the results, keeps state and price history on the `data` branch, and publishes the site.

What gets checked and how often is in `config.json` (home airports, days ahead, refresh
intervals, time budgets). Days 0 and 1 get checked every run; later dates about once a day.

## Points

Points are estimated in the browser from the cash fare at an editable cents-per-point value,
minus the $5.60 security fee per flight. Southwest and JetBlue price awards from cash fares, so
those run close; Delta, United, American and Atmos are dynamic, so check before transferring.
Card transfer partners live in `site/app.js` (`BANKS`).

## If something breaks

- **Status page** (`#status` on the site) shows the last run, searches per source and refusals.
- **Frontier refusing GitHub's servers** shows as a red banner. Rerun later, lower volume in
  `config.json`, or run the scanner from a home computer.
- **GitHub pauses scheduled workflows after 60 days without repo activity.** Each run calls the
  API to keep it on; if it ever stops, open Actions and re-enable "Scan and publish".

## Run it locally

    pip install -r requirements.txt
    python -m scraper.run scan --data data --out parts/0 --limit 5
    python -m scraper.run merge --data data --parts parts --site site/data
    python -m http.server -d site 8000

Tests: `pip install pytest && python -m pytest -q tests`

Not affiliated with Frontier Airlines or any airline. Confirm fares on the airline's site.
