#!/usr/bin/env python3
"""Checks the five-county service area for storms and writes the matching email.

  python3 storm_check.py                 upcoming storms + damage reports, last 2 days
  python3 storm_check.py --since DATE --until DATE    replay a past storm (YYYY-MM-DD)

It never sends anything. If a storm qualifies, the finished email is written to
out/. Uses only free National Weather Service data and the standard library.
"""
import argparse, collections, datetime as dt, html, json, os, pathlib, re, sys, urllib.request
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = pathlib.Path(__file__).resolve().parent
PLACES = {"Delaware": (39.92, -75.39), "Montgomery": (40.12, -75.34), "Chester": (39.96, -75.61),
          "Bucks": (40.31, -75.13), "Philadelphia": (39.95, -75.16)}
# What counts as a storm worth emailing about
GUST_MPH = 50        # forecast gust that triggers a "before" email
HAIL_IN = 1.0        # one report this size triggers an "after" email
DAMAGE_REPORTS = 5   # or this many wind-damage / 58+ mph reports in one day
ALERTS = {"High Wind Watch", "High Wind Warning", "Severe Thunderstorm Watch", "Severe Thunderstorm Warning",
          "Tornado Watch", "Tornado Warning", "Hurricane Watch", "Hurricane Warning", "Tropical Storm Watch",
          "Tropical Storm Warning", "Ice Storm Warning"}
SLIGHT_OR_HIGHER = {"SLGT", "ENH", "MDT", "HIGH"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "storm-check/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def inside(x, y, ring):
    hit, j = False, len(ring) - 1
    for i, (xi, yi, *_) in enumerate(ring):
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def upcoming(errors):
    """Returns [(county, day, reason)] for the coming week."""
    found, peak = [], {}
    for county, (lat, lon) in PLACES.items():
        try:
            for f in get(f"https://api.weather.gov/alerts/active?point={lat},{lon}")["features"]:
                p = f["properties"]
                if p["event"] in ALERTS:
                    day = dt.datetime.fromisoformat(p.get("onset") or p["effective"]).astimezone(ET).date()
                    found.append((county, day, p["event"]))
            grid = get(get(f"https://api.weather.gov/points/{lat},{lon}")["properties"]["forecastGridData"])
            gusts = [(round(v["value"] / 1.609344), v["validTime"].split("/")[0])
                     for v in grid["properties"]["windGust"]["values"] if v["value"] is not None]
            if not gusts:
                raise ValueError("no gust forecast returned")
            mph, when = max(gusts)
            day = dt.datetime.fromisoformat(when).astimezone(ET).date()
            peak[county] = (mph, day)
            if mph >= GUST_MPH:
                found.append((county, day, f"gusts to {mph} mph forecast"))
        except Exception as e:
            errors.append(f"forecast for {county}: {e}")
    today = dt.datetime.now(ET).date()
    for n in (1, 2, 3):
        try:
            for f in get(f"https://www.spc.noaa.gov/products/outlook/day{n}otlk_cat.nolyr.geojson")["features"]:
                if f["properties"].get("LABEL") not in SLIGHT_OR_HIGHER:
                    continue
                g = f["geometry"]
                polys = [g["coordinates"]] if g["type"] == "Polygon" else g.get("coordinates", [])
                for county, (lat, lon) in PLACES.items():
                    if any(inside(lon, lat, p[0]) and not any(inside(lon, lat, h) for h in p[1:]) for p in polys):
                        found.append((county, today + dt.timedelta(days=n - 1), "severe thunderstorm risk"))
        except Exception as e:
            errors.append(f"severe outlook day {n}: {e}")
    return found, peak


def town(name):
    """'1 S Nether Providence T' -> 'Nether Providence'"""
    name = re.sub(r"^\d+\s+[NSEW]{1,3}\s+", "", name.strip())
    return re.sub(r"\s+(Township|Townshi|Townsh|Towns|Town|Twp|Tw|T)$", "", name)


def reports(since, until):
    """Returns {day: [report]} for real roof-damage reports in the five counties."""
    start = dt.datetime.combine(since, dt.time(), ET).astimezone(dt.timezone.utc)
    end = dt.datetime.combine(until + dt.timedelta(days=1), dt.time(), ET).astimezone(dt.timezone.utc)
    f = "%Y-%m-%dT%H:%MZ"
    rows = get("https://mesonet.agron.iastate.edu/api/1/nws/lsrs_by_point.json?lat=40.05&lon=-75.4"
               f"&radius_miles=60&begints={start.strftime(f)}&endts={end.strftime(f)}")["data"]
    days, seen = collections.defaultdict(list), set()
    for r in rows:
        if r["state"] != "PA" or r["county"] not in PLACES:
            continue
        kind, mag = r["typetext"].upper(), float(r["magnitude"] or 0)
        what = ("hail" if kind == "HAIL" else "damage" if "WND DMG" in kind
                else "gust" if "GST" in kind and mag >= 58 else None)
        key = (r["valid"], r["city"], what, mag)
        if not what or key in seen:
            continue
        seen.add(key)
        day = dt.datetime.fromisoformat(r["valid"].replace("Z", "+00:00")).astimezone(ET).date()
        days[day].append({"what": what, "size": mag, "town": town(r["city"]), "county": r["county"]})
    return days


def qualifies(rs):
    hail = max((r["size"] for r in rs if r["what"] == "hail"), default=0)
    return hail >= HAIL_IN or sum(r["what"] != "hail" for r in rs) >= DAMAGE_REPORTS


def join(names):
    names = list(names)
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def nice(day):
    return f"{day:%A}, {day:%B} {day.day}"


def write(name, campaign, subject, preview, headline, intro, check_title, checks, offer):
    page = (HERE / "email-template.html").read_text()
    fill = {"SUBJECT": subject, "PREVIEW": preview, "HEADLINE": headline, "INTRO": intro,
            "CHECK_TITLE": check_title, "OFFER": offer,
            "ADDRESS": os.environ.get("MAIL_ADDRESS", "ADD THE MAILING ADDRESS BEFORE SENDING"),
            "SITE": f"https://www.tigerroofingmasonry.co/?utm_source=email&utm_medium=email&utm_campaign={campaign}"}
    for k, v in fill.items():
        page = page.replace(f"[[{k}]]", html.escape(v))
    page = page.replace("[[CHECKS]]", "".join(f"<li>{html.escape(c)}</li>" for c in checks))
    if "[[" in page:
        sys.exit("template has an unfilled field")
    out = HERE / "out"
    out.mkdir(exist_ok=True)
    (out / f"{name}.html").write_text(page)
    print(f"  Subject: {subject}\n  Email:   {out / (name + '.html')}")


def after_email(day, rs):
    big = [r for r in rs if r["what"] == "hail" and r["size"] >= HAIL_IN]
    use = big or [r for r in rs if r["what"] != "hail"]
    towns = [t for t, _ in collections.Counter(r["town"] for r in use).most_common(4)]
    thing = "hail" if big else "wind"
    seen = f"hail of {max(r['size'] for r in big):g} inches or close to it" if big else "wind damage"
    if big:
        lo, hi = min(r["size"] for r in big), max(r["size"] for r in big)
        seen = f"{lo:g}-inch hail" if lo == hi else f"hail from {lo:g} to {hi:g} inches"
    signs = (["Dents in gutters, downspouts or vents", "Dark spots or bruises on shingles",
              "Shingle grit piling up where the downspouts empty"] if big else
             ["Shingles in the yard, or lifted or missing on the roof", "Bent flashing around the chimney or vents",
              "New stains on a ceiling or in the attic"])
    write(f"after-{day}", f"after_{day}", f"Did {day:%A}'s {thing} reach your roof?",
          f"{seen[0].upper()}{seen[1:]} was reported near {towns[0]}. Three things to check from the ground.",
          f"Did {day:%A}'s {thing} reach your roof?",
          f"The National Weather Service logged {seen} on {nice(day)} near {join(towns)}. "
          "Roof damage can be hard to see from the street, and it may not leak until the next heavy rain.",
          "Check these from the ground. Please stay off the roof.", signs,
          "If you spot any of these, or just want to be sure, call us for a free roof inspection. "
          "We'll show you photos of what we find and tell you if it's fine as it is.")


def before_email(items):
    day = min(d for _, d, _ in items)
    counties = [c for c in PLACES if any(c == x for x, d, _ in items if d == day)]
    reasons = sorted({r for _, d, r in items if d == day})
    where = "Philadelphia" if counties == ["Philadelphia"] else (
        join(counties) + (" counties" if len(counties) > 1 else " County"))
    write(f"before-{day}", f"before_{day}", f"Storm risk {day:%A}: a 5-minute roof check",
          "Three quick things to do before it gets here.", f"Rough weather is possible {day:%A}. Give your roof 5 minutes.",
          f"Forecast for {where} on {nice(day)}: {join(reasons)}. A little prep now can save you a leak later.",
          "Before it arrives, from the ground:",
          ["Look for lifted, curled or missing shingles", "Clear the bottom of your downspouts so water can get away",
           "Take a few photos of your roof, so you have a before picture"],
          "Already see a problem or have a leak? Call us and we'll take a look. Roof inspections are free.")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--since", type=dt.date.fromisoformat)
    a.add_argument("--until", type=dt.date.fromisoformat)
    a = a.parse_args()
    today, errors = dt.datetime.now(ET).date(), []
    if not a.since:
        items, peak = upcoming(errors)
        print("COMING UP (next 7 days)")
        for c, d, r in sorted(set(items), key=lambda i: (i[1], i[0])):
            print(f"  {nice(d)}: {c}: {r}")
        if items:
            before_email(items)
        elif not errors:
            print("  No storm worth an email.")
        for c, (mph, d) in peak.items():
            print(f"  {c}: top forecast gust {mph} mph, {nice(d)}")
    since = a.since or today - dt.timedelta(days=2)
    print(f"ALREADY HIT ({since} to {a.until or today})")
    try:
        days = reports(since, a.until or today)
        hits = [d for d in sorted(days) if qualifies(days[d])]
        for d in hits:
            c = collections.Counter(r["what"] for r in days[d])
            print(f"  {nice(d)}: " + ", ".join(f"{n} {k} report(s)" for k, n in c.items()))
            after_email(d, days[d])
        if not hits:
            print(f"  No day qualified ({sum(map(len, days.values()))} smaller report(s) seen).")
    except Exception as e:
        errors.append(f"storm reports: {e}")
    if errors:
        print("COULD NOT CHECK (do not treat as all clear):\n  " + "\n  ".join(errors))
        sys.exit(1)


if __name__ == "__main__":
    main()
