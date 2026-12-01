#!/usr/bin/env python3
"""Answer all 20 eval questions with Cypher against store/teaming.rl and compare with questions.yaml.

verify.py checks the expected answers against the live USAspending API. This script checks that the
graph we ship gives the same answers, using the same exact-match rule as score.py (names normalized,
`pairs` compared too). It is a data check, not the scored run: the queries were written knowing the
questions, so its result is NOT the "graph X/20" headline number.

Usage:
    python eval/graph_check.py                 # all 20, store/teaming.rl
    python eval/graph_check.py Q07 Q18         # some
    python eval/graph_check.py --store other.rl --write eval/answers-graph-check.yaml
Exit code 0 = every checked question matches exactly.
"""
import argparse
import sys
from pathlib import Path

import relate
import yaml

sys.path.insert(0, str(Path(__file__).parent))
from score import score  # noqa: E402  (same exact-match rule as the scored run)

# Reusable path fragments (schema.md "Path tip")
IN_STATE = "-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:$state})"
BASED_IN = "-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:$state})"
SUB_AGENCY = "(sa:SubAgency {code:$sa})<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)"

Q = {
    # one-hop
    "Q01": ("single", f"MATCH (a:Award {{stub:false}}){IN_STATE}, (a)-[:AWARDED_TO]->(r:Recipient) "
                      "RETURN r.name AS v, count(a) AS n ORDER BY n DESC LIMIT 1", {"state": "SD"}),
    "Q02": ("single", f"MATCH (a:Award {{stub:false}}){IN_STATE}, (a)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency) "
                      "RETURN sa.name AS v, count(a) AS n ORDER BY n DESC LIMIT 1", {"state": "MN"}),
    "Q03": ("single", f"MATCH (a:Award {{stub:false}}){IN_STATE}, (a)-[:AWARDED_TO]->(r:Recipient) "
                      "RETURN r.name AS v, sum(a.obligated) AS n ORDER BY n DESC LIMIT 1", {"state": "IA"}),
    "Q04": ("set", f"MATCH (:SetAside {{code:'HZC'}})<-[:SET_ASIDE_FOR]-(a:Award {{stub:false}}){IN_STATE}, "
                   "(a)-[:AWARDED_TO]->(r:Recipient) RETURN DISTINCT r.name AS v", {"state": "IA"}),
    "Q05": ("set", f"MATCH (:NAICS {{code:'541512'}})<-[:CLASSIFIED_AS]-(a:Award {{stub:false}}){IN_STATE}, "
                   "(a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) RETURN DISTINCT ag.name AS v", {"state": "ND"}),
    "Q06": ("single", f"MATCH (s:Subaward){IN_STATE}, (s)-[:SUBAWARDED_TO]->(r:Recipient) "
                      "RETURN r.name AS v, count(s) AS n ORDER BY n DESC LIMIT 1", {"state": "NE"}),
    # two-hop
    "Q07": ("pairs", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(s:Subaward){IN_STATE}, "
                     "(a)-[:AWARDED_TO]->(p:Recipient), (s)-[:SUBAWARDED_TO]->(sub:Recipient) "
                     "RETURN DISTINCT p.name AS v, sub.name AS w", {"sa": "4732", "state": "IA"}),
    "Q08": ("set", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(s:Subaward){IN_STATE}, (a)-[:AWARDED_TO]->(p:Recipient) "
                   "RETURN DISTINCT p.name AS v", {"sa": "5700", "state": "NE"}),
    "Q09": ("pairs_sub", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient), "
                         "(a)-[:AWARDED_TO]->(p:Recipient) RETURN DISTINCT p.name AS w, sub.name AS v", {"sa": "1700"}),
    "Q10": ("set", "MATCH (r:Recipient) "
                   "WHERE EXISTS { (r)<-[:AWARDED_TO]-(a:Award {stub:false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'MN'}) } "
                   "AND EXISTS { (r)<-[:AWARDED_TO]-(b:Award {stub:false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'ND'}) } "
                   "RETURN r.name AS v", {}),
    "Q11": ("set", "MATCH (r:Recipient) WHERE EXISTS { (r)<-[:AWARDED_TO]-(:Award {stub:false}) } "
                   "AND EXISTS { (r)<-[:SUBAWARDED_TO]-(:Subaward) } RETURN r.name AS v", {}),
    "Q12": ("pairs", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient), "
                     "(a)-[:AWARDED_TO]->(p:Recipient) RETURN DISTINCT p.name AS v, sub.name AS w", {"sa": "7530"}),
    "Q13": ("set", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(:Recipient {{uei:'YZTLALWM4UC7'}}), "
                   "(a)-[:AWARDED_TO]->(p:Recipient) RETURN DISTINCT p.name AS v", {"sa": "5700"}),
    "Q14": ("set", "MATCH (p:Recipient {name:'GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC.'})<-[:AWARDED_TO]-(a:Award)"
                   "-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient) RETURN DISTINCT sub.name AS v", {}),
    # three-plus
    "Q15": ("pairs", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient){BASED_IN}, "
                     "(a)-[:AWARDED_TO]->(p:Recipient) RETURN DISTINCT p.name AS v, sub.name AS w", {"sa": "2100", "state": "MN"}),
    "Q16": ("pairs", f"MATCH {SUB_AGENCY}-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient){BASED_IN}, "
                     "(a)-[:AWARDED_TO]->(p:Recipient) RETURN DISTINCT p.name AS v, sub.name AS w", {"sa": "4732", "state": "NE"}),
    "Q17": ("set", f"MATCH {SUB_AGENCY}-[:AWARDED_TO]->(:Recipient {{name:'PERATON ENTERPRISE SOLUTIONS LLC'}}), "
                   f"(a)-[:HAS_SUBAWARD]->(s:Subaward){IN_STATE}, (s)-[:SUBAWARDED_TO]->(:Recipient)-[:LOCATED_IN]->(home:Place) "
                   "RETURN DISTINCT home.state AS v", {"sa": "5700", "state": "NE"}),
    "Q18": ("pair", "MATCH (:Recipient {uei:'SC8LMLWA6H51'})<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(a:Award)"
                    "-[:AWARDED_TO]->(p:Recipient), (a)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency) "
                    "RETURN DISTINCT p.name AS v, sa.name AS w", {}),
    "Q19": ("set", "MATCH (r:Recipient {uei:'YZTLALWM4UC7'})<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(:Award)"
                   "-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency) "
                   "WHERE NOT EXISTS { (sa)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(:Award {stub:false})-[:AWARDED_TO]->(r) } "
                   "RETURN DISTINCT sa.name AS v", {}),
    "Q20": ("pairs", f"MATCH (r:Recipient){BASED_IN} WHERE EXISTS {{ (r)<-[:SUBAWARDED_TO]-(:Subaward) }} "
                     "MATCH (r)<-[:AWARDED_TO]-(:Award {stub:false})-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) "
                     "RETURN DISTINCT r.name AS v, ag.name AS w", {"state": "NE"}),
}


def answer(db, qid):
    kind, cypher, params = Q[qid]
    rows = db.execute(cypher, params).data()
    if kind == "single":
        return rows[0]["v"] if rows else None
    if kind == "set":
        return sorted({r["v"] for r in rows})
    if kind == "pair":
        return [rows[0]["v"], rows[0]["w"]] if len(rows) == 1 else [[r["v"], r["w"]] for r in rows]
    if kind == "pairs":  # value = first column; pairs = (v, w)
        return {"value": sorted({r["v"] for r in rows}), "pairs": sorted({(r["v"], r["w"]) for r in rows})}
    if kind == "pairs_sub":  # Q09: value = the subs; pairs = (prime, sub)
        return {"value": sorted({r["v"] for r in rows}), "pairs": sorted({(r["w"], r["v"]) for r in rows})}
    raise ValueError(kind)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--store", default="store/teaming.rl")
    ap.add_argument("--write", help="also save the answers as a score.py answers file")
    args = ap.parse_args()
    qs = yaml.safe_load((Path(__file__).parent / "questions.yaml").read_text())["questions"]
    db = relate.connect(args.store, read_only=True)
    bad, out = 0, {}
    for q in qs:
        if args.ids and q["id"] not in args.ids:
            continue
        got = answer(db, q["id"])
        out[q["id"]] = {"value": got["value"], "pairs": [list(p) for p in got["pairs"]]} if isinstance(got, dict) else got
        exact, part = score(q, out[q["id"]])
        bad += not exact
        print(f"{q['id']} {'OK  ' if exact else 'DIFF'} {got if not isinstance(got, dict) else got['value']}")
        if not exact:
            print(f"     expected: {q['expected']['value']}" + (f" pairs {q['expected']['pairs']}" if "pairs" in q["expected"] else ""))
            if isinstance(got, dict):
                print(f"     got pairs: {got['pairs']}")
    db.close()
    if args.write:
        Path(args.write).write_text(yaml.safe_dump(out, sort_keys=True, allow_unicode=True))
    print("graph matches all" if not bad else f"{bad} question(s) differ in the graph")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
