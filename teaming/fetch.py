#!/usr/bin/env python3
"""Download the Teaming Map data from USAspending.gov (public API, no key, no account).

Scope: prime contracts (A, B, C, D) + procurement subawards with any action dated FY2024-FY2026,
prime NAICS 541511/541512/541519 (IT) plus 518210/541330/541611/541690/561210 (Day 2 widening).
Two pulls (see PULLS): `core` = place of performance SD/MN/IA/NE/ND (primes and subawards);
`sub_home` = subawards to firms based in those states, wherever the work was done.

Each pull goes to data/raw/<pull>/ with the zip, the CSVs and a MANIFEST.json (filters, URL, size,
sha256, row counts). Standard library only. About 1-2 minutes.

Usage: python teaming/fetch.py [--out data/raw] [core] [sub_home]
"""
import argparse
import csv
import hashlib
import json
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

API = "https://api.usaspending.gov/api/v2"
STATES = ["SD", "MN", "IA", "NE", "ND"]
NAICS_IT = ["541511", "541512", "541519"]  # the eval's scope ("IT prime awards")
NAICS_EXTRA = ["518210", "541330", "541611", "541690", "561210"]  # Day 2 widening, HANDOFF issue 1 option (a)
START, END = "2023-10-01", "2026-09-30"  # FY2024 through FY2026
IN_STATES = [{"country": "USA", "state": s} for s in STATES]


def scope(naics, **where):
    return {
        "prime_and_sub_award_types": {"prime_awards": ["A", "B", "C", "D"], "sub_awards": ["procurement"]},
        "time_period": [{"start_date": START, "end_date": END, "date_type": "action_date"}],
        "naics_codes": {"require": naics},
        **where,
    }


# One download per pull, each into data/raw/<name>/ with its own MANIFEST.json.
# `use` says which files import.py loads from it. A sub-only request (prime_awards: []) silently widens to
# every award type, so sub-only pulls ask for A-D primes too and import.py ignores that prime file.
PULLS = {
    # Primes + subawards performed in the 5 states (the Day 1 scope, plus the extra NAICS).
    "core": {"filters": scope(NAICS_IT + NAICS_EXTRA, place_of_performance_locations=IN_STATES),
             "use": ["primes", "subawards"]},
    # Option (b): subawards to firms BASED in the 5 states, wherever the work was done.
    "sub_home": {"filters": scope(NAICS_IT + NAICS_EXTRA, recipient_locations=IN_STATES),
                 "use": ["subawards"]},
}
HEADERS = {"Content-Type": "application/json", "User-Agent": "teaming-map/0.2 (Relate hackathon)"}


def post(path, body):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers=HEADERS, method="POST")
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def fetch(name, spec, out):
    out.mkdir(parents=True, exist_ok=True)
    job = post("/download/awards/", {"filters": spec["filters"], "file_format": "csv"})
    print(f"[{name}] requested", job["file_name"])
    status = {}
    for _ in range(120):  # up to ~20 minutes
        status = get(job["status_url"])
        if status["status"] in ("finished", "failed"):
            break
        time.sleep(10)
    if status.get("status") != "finished":
        sys.exit(f"[{name}] download job did not finish: {status}")

    # Remove files from an earlier fetch: names carry a timestamp, so old CSVs would otherwise pile up
    # next to the new ones. import.py reads only the files listed in MANIFEST.json.
    for old in list(out.glob("*.csv")) + list(out.glob("*.zip")):
        old.unlink()
    zpath = out / job["file_name"]
    urllib.request.urlretrieve(job["file_url"], zpath)
    sha = hashlib.sha256(zpath.read_bytes()).hexdigest()
    with zipfile.ZipFile(zpath) as z:
        names = z.namelist()
        z.extractall(out)

    files = []
    for n in names:
        p = out / n
        with open(p, newline="", encoding="utf-8") as f:
            rows = sum(1 for _ in csv.DictReader(f))
        files.append({"name": n, "rows": rows, "bytes": p.stat().st_size})
        print(f"  {n}: {rows} rows")

    manifest = {
        "pull": name,
        "use": spec["use"],
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "endpoint": API + "/download/awards/",
        "filters": spec["filters"],
        "zip": job["file_name"],
        "file_url": job["file_url"],
        "zip_bytes": zpath.stat().st_size,
        "zip_sha256": sha,
        "files": files,
    }
    (out / "MANIFEST.json").write_text(json.dumps(manifest, indent=2))
    print("  wrote", out / "MANIFEST.json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/raw")
    ap.add_argument("pulls", nargs="*", help=f"which pulls (default all: {', '.join(PULLS)})")
    args = ap.parse_args()
    out = Path(args.out)
    # The Day 1 layout kept one download directly in data/raw/; remove it so nothing stale is left.
    for old in list(out.glob("*.csv")) + list(out.glob("*.zip")) + list(out.glob("MANIFEST.json")):
        old.unlink()
    for name in args.pulls or PULLS:
        fetch(name, PULLS[name], out / name)


if __name__ == "__main__":
    main()
