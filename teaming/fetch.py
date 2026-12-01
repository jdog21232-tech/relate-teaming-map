#!/usr/bin/env python3
"""Download the Teaming Map sample from USAspending.gov (public API, no key, no account).

Scope: prime contracts (A, B, C, D) + procurement subawards with any action dated
FY2024-FY2026, place of performance SD/MN/IA/NE/ND, NAICS 541511/541512/541519.

Writes data/raw/<zip>, extracts the CSVs next to it and records URL, size and sha256
in data/raw/MANIFEST.json. Standard library only.

Usage: python teaming/fetch.py [--out data/raw]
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
NAICS = ["541511", "541512", "541519"]
START, END = "2023-10-01", "2026-09-30"  # FY2024 through FY2026

FILTERS = {
    "prime_and_sub_award_types": {"prime_awards": ["A", "B", "C", "D"], "sub_awards": ["procurement"]},
    "time_period": [{"start_date": START, "end_date": END, "date_type": "action_date"}],
    "place_of_performance_locations": [{"country": "USA", "state": s} for s in STATES],
    "naics_codes": {"require": NAICS},
}
HEADERS = {"Content-Type": "application/json", "User-Agent": "teaming-map/0.1 (Relate hackathon)"}


def post(path, body):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers=HEADERS, method="POST")
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/raw")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    job = post("/download/awards/", {"filters": FILTERS, "file_format": "csv"})
    print("requested", job["file_name"])
    status = {}
    for _ in range(120):  # up to ~20 minutes
        status = get(job["status_url"])
        if status["status"] in ("finished", "failed"):
            break
        time.sleep(10)
    if status.get("status") != "finished":
        sys.exit(f"download job did not finish: {status}")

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
            rows = sum(1 for _ in csv.reader(f)) - 1
        files.append({"name": n, "rows": rows, "bytes": p.stat().st_size})
        print(f"  {n}: {rows} rows")

    manifest = {
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "endpoint": API + "/download/awards/",
        "filters": FILTERS,
        "zip": job["file_name"],
        "file_url": job["file_url"],
        "zip_bytes": zpath.stat().st_size,
        "zip_sha256": sha,
        "files": files,
    }
    (out / "MANIFEST.json").write_text(json.dumps(manifest, indent=2))
    print("wrote", out / "MANIFEST.json")


if __name__ == "__main__":
    main()
