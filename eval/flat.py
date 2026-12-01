#!/usr/bin/env python3
"""Flat keyword-search baseline: answer eval questions from the raw USAspending CSV rows, with no graph.

What a careful analyst gets from the flat download plus a search box:
- The same data snapshot the graph is built from (data/raw/*/), restricted to the same eval scope
  (prime NAICS 541511/541512/541519; prime awards performed in SD/MN/IA/NE/ND; subawards performed there).
  Each subaward row already carries its prime's name and agency (USAspending denormalizes them), so one-row
  "joins" are free; anything that needs two rows linked (a firm's prime row AND its sub row, a sub's home
  state AND its prime's buyer) is not.
- Retrieval: BM25 over every row's text (names, agency, office, NAICS, state names and codes, set-aside,
  business types, description), using the question's words. Top K rows (K = 20, fixed before the first run).
- Answer extraction: the question's wording picks the column to read (firm, prime, subcontractor, sub-agency,
  department, state); "the most" takes the most frequent value (or the largest dollar sum when the question
  says "dollars"); otherwise every distinct value in the top K rows. "And to whom" adds (prime, sub) pairs.

Used by eval/run_eval.py. Standard library only.
"""
import csv
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
K = 20
FIVE = {"SD", "MN", "IA", "NE", "ND"}
IT = {"541511", "541512", "541519"}
STOP = set("""a an and are as at be by did do does for from has have holding how in into is it its of on or our
the their them these this those to under was were what when where which who whom whose why with within won
work also own any most firm firms fy2024 fy2026 performed""".split())


def tokens(text):
    out = []
    for t in re.findall(r"[a-z0-9]+", text.lower()):
        if t in STOP or len(t) < 2:
            continue
        out.append(t[:-1] if len(t) > 3 and t.endswith("s") and not t.endswith("ss") else t)  # plural -> singular
    return out


def load():
    primes, subs = {}, {}
    for mpath in sorted(RAW.glob("*/MANIFEST.json")):
        m = json.loads(mpath.read_text())
        for f in m["files"]:
            path = mpath.parent / f["name"]
            if f["name"].startswith("Contracts_PrimeAwardSummaries_") and "primes" in m["use"]:
                for r in csv.DictReader(open(path, newline="", encoding="utf-8")):
                    if r["naics_code"] in IT and r["primary_place_of_performance_state_code"] in FIVE:
                        primes.setdefault(r["contract_award_unique_key"], r)
            elif f["name"].startswith("Contracts_Subawards_") and "subawards" in m["use"]:
                for r in csv.DictReader(open(path, newline="", encoding="utf-8")):
                    if r["prime_award_naics_code"] in IT and r["subaward_primary_place_of_performance_state_code"] in FIVE:
                        subs.setdefault((r["subaward_sam_report_id"], r["subaward_number"]), r)
    rows = []
    for r in primes.values():
        text = " ".join([
            "prime award contract", r["recipient_name"], r["awarding_agency_name"], r["awarding_sub_agency_name"],
            r["awarding_office_name"], r["naics_code"], r["naics_description"], r["primary_place_of_performance_state_name"],
            r["primary_place_of_performance_state_code"], r["recipient_state_name"], r["type_of_set_aside"],
            r["type_of_set_aside_code"], r["prime_award_base_transaction_description"]])
        rows.append({"kind": "prime", "firm": r["recipient_name"], "prime": r["recipient_name"], "sub": None,
                     "sub_agency": r["awarding_sub_agency_name"], "department": r["awarding_agency_name"],
                     "state": r["recipient_state_code"], "dollars": float(r["total_obligated_amount"] or 0), "text": text})
    for r in subs.values():
        text = " ".join([
            "subaward subcontract subcontractor sub", r["subawardee_name"], "prime", r["prime_awardee_name"],
            r["prime_award_awarding_agency_name"], r["prime_award_awarding_sub_agency_name"],
            r["prime_award_awarding_office_name"], r["prime_award_naics_code"], r["prime_award_naics_description"],
            r["subaward_primary_place_of_performance_state_name"], r["subaward_primary_place_of_performance_state_code"],
            r["subawardee_state_name"], r["subawardee_state_code"], r["subawardee_business_types"], r["subaward_description"]])
        rows.append({"kind": "sub", "firm": r["subawardee_name"], "prime": r["prime_awardee_name"], "sub": r["subawardee_name"],
                     "sub_agency": r["prime_award_awarding_sub_agency_name"], "department": r["prime_award_awarding_agency_name"],
                     "state": r["subawardee_state_code"], "dollars": float(r["subaward_amount"] or 0), "text": text})
    return rows


CUES = [  # (column, wording cue), checked in this order
    ("sub_agency", r"sub-agenc"),
    ("department", r"which (federal )?departments"),
    ("state", r"which states"),
    ("sub", r"subcontractors\b|subcontracted under|the most subawards"),
    ("prime", r"which primes|under which prime"),
]


def pick_column(low):
    """The column the question asks for. The leading clause decides first ("Which firms ..., and for which
    sub-agencies?" asks for firms); only if it has no cue does the rest of the question count."""
    lead = re.split(r",| and (?:from|for|to) which|\?", low)[0]
    for text in (lead, low):
        for col, cue in CUES:
            if re.search(cue, text):
                return col
    return "firm"


class Flat:
    def __init__(self):
        self.rows = load()
        self.docs = [Counter(tokens(r["text"])) for r in self.rows]
        self.lens = [sum(d.values()) for d in self.docs]
        self.avg = sum(self.lens) / len(self.lens)
        df = Counter(t for d in self.docs for t in d)
        n = len(self.docs)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}
        self.post = defaultdict(list)
        for i, d in enumerate(self.docs):
            for t in d:
                self.post[t].append(i)

    def search(self, q, k=K):
        scores = defaultdict(float)
        for t in set(tokens(q)):
            for i in self.post.get(t, []):
                tf = self.docs[i][t]
                scores[i] += self.idf[t] * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * self.lens[i] / self.avg))
        return [self.rows[i] for i, _ in sorted(scores.items(), key=lambda x: -x[1])[:k]]

    def ask(self, q):
        low = q.lower()
        hits = self.search(q)
        col = pick_column(low)
        vals = [h[col] for h in hits if h[col]]
        out = {"column": col, "hits": len(hits)}
        if "the most" in low or "top" in low.split()[:3]:
            if "dollars" in low:
                c = Counter()
                for h in hits:
                    if h[col]:
                        c[h[col]] += h["dollars"]
            else:
                c = Counter(vals)
            out["answer"] = c.most_common(1)[0][0] if c else None
        elif "which prime, and for which sub-agency" in low:  # ordered pair question
            h = next((h for h in hits if h["kind"] == "sub"), None)
            out["answer"] = [h["prime"], h["sub_agency"]] if h else None
        else:
            out["answer"] = sorted(set(vals))
        if "to whom" in low or "who was the sub" in low:
            out["pairs"] = sorted({(h["prime"], h["sub"]) for h in hits if h["kind"] == "sub"})
        out["evidence"] = [{k: h[k] for k in ("kind", "firm", "prime", "sub_agency", "state")} for h in hits[:5]]
        return out
