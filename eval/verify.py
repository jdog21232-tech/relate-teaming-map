#!/usr/bin/env python3
"""Re-check every expected answer in eval/questions.yaml against the live USAspending.gov API.

Public API, no key, no account. Each question has its own check function that runs a
question-specific query (agency, set-aside, NAICS or state filter) and computes the answer
from the rows it gets back. The result is compared with `expected` in questions.yaml.

Usage:
    python eval/verify.py            # check all 20
    python eval/verify.py Q07 Q18    # check some
Exit code 0 = every checked answer still matches.

Needs: Python 3.9+, PyYAML (pip install pyyaml). Nothing else.
"""
import json
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import yaml

API = "https://api.usaspending.gov/api/v2"
HEADERS = {"Content-Type": "application/json", "User-Agent": "teaming-map-eval/0.1"}
STATES = ["SD", "MN", "IA", "NE", "ND"]
NAICS = ["541511", "541512", "541519"]
TIME = [{"start_date": "2023-10-01", "end_date": "2026-09-30"}]  # FY2024-FY2026
CONTRACTS = ["A", "B", "C", "D"]

PRIME_FIELDS = ["Award ID", "Recipient Name", "Recipient UEI", "Award Amount", "Awarding Agency",
                "Awarding Sub Agency", "NAICS", "Place of Performance State Code", "generated_internal_id"]
SUB_FIELDS = ["Sub-Award ID", "Sub-Awardee Name", "Sub-Recipient UEI", "Sub-Award Amount", "Awarding Agency",
              "Awarding Sub Agency", "Prime Award ID", "Prime Recipient Name", "Prime Award Recipient UEI",
              "NAICS", "Sub-Award Primary Place of Performance", "Sub-Recipient Location"]

_cache = {}


def post(path, body):
    key = path + json.dumps(body, sort_keys=True)
    if key in _cache:
        return _cache[key]
    for attempt in range(4):
        try:
            req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers=HEADERS)
            with urllib.request.urlopen(req, timeout=120) as r:
                _cache[key] = json.load(r)
                return _cache[key]
        except Exception as e:  # network hiccup: retry
            if attempt == 3:
                raise
            print(f"  retry ({e})", file=sys.stderr)
            time.sleep(3)


def filters(states, naics=NAICS, **extra):
    f = {"time_period": TIME, "award_type_codes": CONTRACTS, "naics_codes": {"require": naics},
         "place_of_performance_locations": [{"country": "USA", "state": s} for s in states]}
    f.update(extra)
    return f


def subtier(name, toptier):
    return {"agencies": [{"type": "awarding", "tier": "subtier", "name": name, "toptier_name": toptier}]}


def rows(level, f):
    """All rows of spending_by_award for one filter set (level = awards | subawards)."""
    fields, sort = (PRIME_FIELDS, "Award Amount") if level == "awards" else (SUB_FIELDS, "Sub-Award Amount")
    out, page = [], 1
    while True:
        d = post("/search/spending_by_award/", {"filters": f, "spending_level": level, "fields": fields,
                                                 "limit": 100, "page": page, "sort": sort, "order": "desc"})
        out += d["results"]
        if not d["page_metadata"].get("hasNext"):
            return out
        page += 1


def primes(states, **kw):
    return rows("awards", filters(states, **kw))


def subs(states, **kw):
    return rows("subawards", filters(states, **kw))


def sub_home(r):
    return (r.get("Sub-Recipient Location") or {}).get("state_code")


def top(counter):
    (name, n), *rest = counter.most_common()
    return name, n, (rest[0] if rest else None)


# ---------- one check function per question; each returns (answer, evidence) ----------

def q01():
    c = Counter(r["Recipient Name"] for r in primes(["SD"]))
    name, n, runner = top(c)
    return name, f"{n} awards; runner-up {runner}"


def q02():
    c = Counter(r["Awarding Sub Agency"] for r in primes(["MN"]))
    name, n, runner = top(c)
    return name, f"{n} of {sum(c.values())} awards; runner-up {runner}"


def q03():
    c = Counter()
    for r in primes(["IA"]):
        c[r["Recipient Name"]] += r["Award Amount"] or 0
    name, n, runner = top(c)
    return name, f"${n:,.0f} obligated; runner-up {runner[0]} ${runner[1]:,.0f}"


def q04():
    c = Counter(r["Recipient Name"] for r in primes(["IA"], set_aside_type_codes=["HZC"]))
    return sorted(c), dict(c)


def q05():
    c = Counter(r["Awarding Agency"] for r in primes(["ND"], naics=["541512"]))
    return sorted(c), dict(c)


def q06():
    c = Counter(r["Sub-Awardee Name"] for r in subs(["NE"]))
    name, n, runner = top(c)
    return name, f"{n} subawards; runner-up {runner}"


def q07():
    s = subs(["IA"], **subtier("Federal Acquisition Service", "General Services Administration"))
    pairs = sorted({(r["Prime Recipient Name"], r["Sub-Awardee Name"]) for r in s})
    return {"value": sorted({p for p, _ in pairs}), "pairs": pairs}, pairs


def q08():
    s = subs(["NE"], **subtier("Department of the Air Force", "Department of Defense"))
    return sorted({r["Prime Recipient Name"] for r in s}), len(s)


def q09():
    s = subs(STATES, **subtier("Department of the Navy", "Department of Defense"))
    trip = sorted({(r["Prime Recipient Name"], r["Sub-Awardee Name"], sub_home(r)) for r in s})
    return {"value": sorted({t[1] for t in trip}), "pairs": sorted({t[:2] for t in trip})}, trip


def q10():
    mn = {r["Recipient UEI"]: r["Recipient Name"] for r in primes(["MN"])}
    nd = {r["Recipient UEI"] for r in primes(["ND"])}
    return sorted(mn[u] for u in mn if u in nd), "matched on UEI"


def q11():
    p = {r["Recipient UEI"]: r["Recipient Name"] for r in primes(STATES)}
    s = {r["Sub-Recipient UEI"] for r in subs(STATES)}
    return sorted(p[u] for u in p if u in s), "matched on UEI"


def q12():
    s = subs(STATES, **subtier("Centers for Medicare and Medicaid Services", "Department of Health and Human Services"))
    pairs = sorted({(r["Prime Recipient Name"], r["Sub-Awardee Name"]) for r in s})
    return {"value": sorted({p for p, _ in pairs}), "pairs": pairs}, pairs


def q13():
    s = subs(STATES, **subtier("Department of the Air Force", "Department of Defense"))
    s = [r for r in s if r["Sub-Recipient UEI"] == "YZTLALWM4UC7"]
    return sorted({r["Prime Recipient Name"] for r in s}), f"{len(s)} subawards to Sterling"


def q14():
    s = [r for r in subs(STATES) if r["Prime Recipient Name"] == "GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC."]
    return sorted({r["Sub-Awardee Name"] for r in s}), sorted({(r["Sub-Awardee Name"], r["Awarding Sub Agency"]) for r in s})


def q15():
    s = subs(STATES, **subtier("Department of the Army", "Department of Defense"))
    hit = sorted({(r["Prime Recipient Name"], r["Sub-Awardee Name"], r["Prime Award ID"]) for r in s if sub_home(r) == "MN"})
    return {"value": sorted({h[0] for h in hit}), "pairs": sorted({h[:2] for h in hit})}, hit


def q16():
    s = subs(STATES, **subtier("Federal Acquisition Service", "General Services Administration"))
    hit = sorted({(r["Prime Recipient Name"], r["Sub-Awardee Name"]) for r in s if sub_home(r) == "NE"})
    return {"value": sorted({h[0] for h in hit}), "pairs": hit}, hit


def q17():
    s = subs(["NE"], **subtier("Department of the Air Force", "Department of Defense"))
    s = [r for r in s if r["Prime Recipient Name"] == "PERATON ENTERPRISE SOLUTIONS LLC"]
    return sorted({sub_home(r) for r in s}), f"{len(s)} subawards, {len({r['Sub-Recipient UEI'] for r in s})} subs"


def q18():
    s = [r for r in subs(STATES) if r["Sub-Recipient UEI"] == "SC8LMLWA6H51"]  # Regency Consulting Inc
    hit = sorted({(r["Prime Recipient Name"], r["Awarding Sub Agency"], r["Prime Award ID"]) for r in s})
    return [hit[0][0], hit[0][1]] if len(hit) == 1 else hit, hit


def q19():
    uei = "YZTLALWM4UC7"
    as_prime = {(r["Awarding Agency"], r["Awarding Sub Agency"]) for r in primes(STATES) if r["Recipient UEI"] == uei}
    as_sub = {(r["Awarding Agency"], r["Awarding Sub Agency"]) for r in subs(STATES) if r["Sub-Recipient UEI"] == uei}
    return sorted(sa for _, sa in as_sub - as_prime), sorted(as_sub - as_prime)


def q20():
    ne_subs = {r["Sub-Recipient UEI"]: r["Sub-Awardee Name"] for r in subs(STATES) if sub_home(r) == "NE"}
    agencies = defaultdict(set)
    for r in primes(STATES):
        if r["Recipient UEI"] in ne_subs:
            agencies[r["Recipient Name"]].add(r["Awarding Agency"])
    return ({"value": sorted(agencies), "pairs": sorted((k, a) for k, v in agencies.items() for a in v)},
            {k: sorted(v) for k, v in agencies.items()})


CHECKS = {f"Q{i:02d}": globals()[f"q{i:02d}"] for i in range(1, 21)}


def norm(x, top=True):
    """Sets compare unordered; an inner (prime, sub) pair keeps its order."""
    if isinstance(x, (list, tuple, set)):
        items = [norm(i, top=False) for i in x]
        return sorted(items) if top else items
    return " ".join(str(x).upper().replace(".", "").replace(",", "").split())


def main():
    qs = yaml.safe_load((Path(__file__).parent / "questions.yaml").read_text())["questions"]
    want = set(sys.argv[1:])
    bad = 0
    for q in qs:
        if want and q["id"] not in want:
            continue
        got, evidence = CHECKS[q["id"]]()
        pairs = None
        if isinstance(got, dict):  # questions with prime -> sub pairs: check both parts (exact match needs both)
            got, pairs = got["value"], got["pairs"]
        ok = norm(got) == norm(q["expected"]["value"])
        if "pairs" in q["expected"]:
            ok = ok and pairs is not None and norm(pairs) == norm(q["expected"]["pairs"])
        bad += not ok
        print(f"{q['id']} {'OK ' if ok else 'DIFF'} {got}")
        print(f"     evidence: {evidence}")
        if not ok:
            print(f"     expected: {q['expected']['value']}")
            if "pairs" in q["expected"]:
                print(f"     pairs got {pairs}\n     pairs expected {q['expected']['pairs']}")
    print("all match" if not bad else f"{bad} answer(s) differ")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
