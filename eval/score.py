#!/usr/bin/env python3
"""Score a system's answers against eval/questions.yaml (exact-match and partial).

Answers file (YAML), one entry per question id. Missing id = no answer = 0.
    Q01: "Sterling Computers Corp"
    Q04: ["Regency Consulting Inc"]
    Q07:
      value: ["Booz Allen Hamilton Inc", "General Dynamics Information Technology Inc"]
      pairs: [["Booz Allen Hamilton", "Roboflow Inc"], ...]

Usage: python eval/score.py eval/answers-graph.yaml [--detail]
Rules: eval/README.md ("Scoring").
"""
import re
import sys
from pathlib import Path

import yaml

SUFFIXES = {"INC", "INCORPORATED", "LLC", "LLP", "LP", "LTD", "CO", "CORP", "CORPORATION", "COMPANY", "THE"}
ALIASES = {  # USAspending spells some sub-agencies two ways (prime file vs subaward file)
    "DEPT OF THE AIR FORCE": "DEPARTMENT OF THE AIR FORCE",
    "DEPT OF THE ARMY": "DEPARTMENT OF THE ARMY",
    "DEPT OF THE NAVY": "DEPARTMENT OF THE NAVY",
    "HOUSING AND URBAN DEVELOPMENT DEPARTMENT OF": "DEPARTMENT OF HOUSING AND URBAN DEVELOPMENT",
    "VETERANS AFFAIRS DEPARTMENT OF": "DEPARTMENT OF VETERANS AFFAIRS",
}


def norm(x):
    s = re.sub(r"\([^)]*\)", " ", str(x).upper())          # drop "(DOD)", "(MDA)" ...
    s = re.sub(r"[^A-Z0-9 ]", " ", s.replace("L.L.C.", "LLC").replace("&", " AND "))
    s = " ".join(s.split())
    s = ALIASES.get(s, s)
    words = s.split()
    while len(words) > 1 and words[-1] in SUFFIXES:          # "STERLING COMPUTERS CORPORATION" == "STERLING COMPUTERS"
        words.pop()
    return " ".join(words)


def as_set(v):
    if v is None:
        return set()
    if isinstance(v, (str, int, float)):
        v = [v]
    return {norm(i) for i in v}


def as_pairs(v):
    return {(norm(a), norm(b)) for a, b in (v or [])}


def f1(got, want):
    if not got or not want:
        return 0.0
    tp = len(got & want)
    if tp == 0:
        return 0.0
    p, r = tp / len(got), tp / len(want)
    return 2 * p * r / (p + r)


def score(q, ans):
    """Return (exact 0/1, partial 0..1)."""
    exp = q["expected"]
    if isinstance(ans, dict):
        val, pairs = ans.get("value"), ans.get("pairs")
    else:
        val, pairs = ans, None
    if q["answer_type"] == "pair":                           # ordered: [prime, sub-agency]
        got = [norm(i) for i in (val or [])]
        want = [norm(i) for i in exp["value"]]
        hits = sum(1 for g, w in zip(got, want) if g == w)
        return int(hits == len(want) and len(got) == len(want)), hits / len(want)
    ex = as_set(val) == as_set(exp["value"])
    part = f1(as_set(val), as_set(exp["value"]))
    if "pairs" in exp:                                       # "...and to whom?" questions
        ex = ex and as_pairs(pairs) == as_pairs(exp["pairs"])
        part = (part + f1(as_pairs(pairs), as_pairs(exp["pairs"]))) / 2
    return int(ex), part


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    qs = yaml.safe_load((Path(__file__).parent / "questions.yaml").read_text())["questions"]
    answers = yaml.safe_load(Path(sys.argv[1]).read_text()) or {}
    detail = "--detail" in sys.argv
    ex_total = part_total = 0.0
    by_hops = {}
    for q in qs:
        e, p = score(q, answers.get(q["id"])) if q["id"] in answers else (0, 0.0)
        ex_total += e
        part_total += p
        h = by_hops.setdefault(q["hops"], [0, 0.0, 0])
        h[0] += e; h[1] += p; h[2] += 1
        if detail:
            print(f"{q['id']} hops={q['hops']} exact={e} partial={p:.2f}")
    print(f"exact   {int(ex_total)}/{len(qs)}")
    print(f"partial {part_total:.1f}/{len(qs)}")
    for h in sorted(by_hops):
        e, p, n = by_hops[h]
        print(f"  {h}-hop: exact {e}/{n}, partial {p:.1f}/{n}")


if __name__ == "__main__":
    main()
