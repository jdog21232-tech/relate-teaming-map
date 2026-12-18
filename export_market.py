#!/usr/bin/env python3
"""Export the market-research graph of store/teaming.rl to web/data/market.json for the browser's Market research tab.

Unlike web/data/slice.json (only the prime -> sub chains, for the Teaming paths tab), this holds EVERY prime award
(4,060, plus the stub awards that carry subawards), every subaward and firm, the buyers, NAICS, set-asides and
states, as real nodes and relationships with the schema's names. It also ships, from teaming/report.py, the report
Cypher (SECTIONS, FIRM, SOURCES), the question parser's vocabulary and the buyer/firm name lists, so the page runs
the exact same queries as `teaming report` over the same records (tests/test_report.py checks both agree).

Two simplifications, both invisible to the report queries: place of performance and a firm's home are rolled up
from county to state (the queries walk PART_OF*0..1 to the state either way), and PSC codes are left out.

Usage: python web/export_market.py   (re-run after teaming/import.py or a change to teaming/report.py)
"""
import json
import sys
from pathlib import Path

import relate

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from teaming import report as R  # noqa: E402

OUT = ROOT / "web" / "data" / "market.json"


def main():
    db = relate.connect(str(ROOT / "store" / "teaming.rl"), read_only=True)
    q = lambda c: db.execute(c).data()  # noqa: E731
    keep_award = "a.stub = false OR EXISTS { (a)-[:HAS_SUBAWARD]->() }"
    nodes = {
        "Award": q(f"MATCH (a:Award) WHERE {keep_award} RETURN a.key AS key, a.piid AS piid, a.obligated AS obligated, "
                   "a.fy AS fy, a.last_action_date AS last_action_date, a.url AS url, a.description AS description, a.stub AS stub"),
        "Subaward": q("MATCH (s:Subaward) RETURN s.key AS key, s.number AS number, s.amount AS amount, s.fy AS fy"),
        "Recipient": q("MATCH (r:Recipient) RETURN r.key AS key, r.name AS name, r.city AS city, r.state AS state, "
                       "r.small_business AS small_business, r.woman_owned AS woman_owned, r.veteran_owned AS veteran_owned, "
                       "r.sdvosb AS sdvosb, r.minority_owned AS minority_owned, r.sba_8a AS sba_8a, r.hubzone AS hubzone, "
                       "r.parent_uei AS parent_uei, r.parent_name AS parent_name"),
        "Office": q("MATCH (o:Office) RETURN o.code AS key, o.code AS code, o.name AS name"),
        "SubAgency": q("MATCH (s:SubAgency) RETURN s.code AS key, s.code AS code, s.name AS name"),
        "Agency": q("MATCH (g:Agency) RETURN g.code AS key, g.code AS code, g.name AS name"),
        "NAICS": q("MATCH (n:NAICS) RETURN n.code AS key, n.code AS code, n.description AS description"),
        "SetAside": q("MATCH (s:SetAside) RETURN s.code AS key, s.code AS code, s.name AS name"),
        "Place": q("MATCH (p:Place {level:'state'}) RETURN p.key AS key, p.name AS name, p.level AS level, p.state AS state"),
    }
    keep = {label: {n["key"] for n in rows} for label, rows in nodes.items()}
    groups = [
        ("AWARDED_BY", "Award", "Office", "MATCH (a:Award)-[:AWARDED_BY]->(o:Office) RETURN a.key AS f, o.code AS t"),
        ("AWARDED_BY", "Award", "SubAgency", "MATCH (a:Award)-[:AWARDED_BY]->(o:SubAgency) RETURN a.key AS f, o.code AS t"),
        ("PART_OF", "Office", "SubAgency", "MATCH (o:Office)-[:PART_OF]->(s:SubAgency) RETURN o.code AS f, s.code AS t"),
        ("PART_OF", "SubAgency", "Agency", "MATCH (s:SubAgency)-[:PART_OF]->(g:Agency) RETURN s.code AS f, g.code AS t"),
        ("AWARDED_TO", "Award", "Recipient", "MATCH (a:Award)-[:AWARDED_TO]->(r:Recipient) RETURN a.key AS f, r.key AS t"),
        ("HAS_SUBAWARD", "Award", "Subaward", "MATCH (a:Award)-[:HAS_SUBAWARD]->(s:Subaward) RETURN a.key AS f, s.key AS t"),
        ("SUBAWARDED_TO", "Subaward", "Recipient", "MATCH (s:Subaward)-[:SUBAWARDED_TO]->(r:Recipient) RETURN s.key AS f, r.key AS t"),
        ("CLASSIFIED_AS", "Award", "NAICS", "MATCH (a:Award)-[:CLASSIFIED_AS]->(n:NAICS) RETURN a.key AS f, n.code AS t"),
        ("SET_ASIDE_FOR", "Award", "SetAside", "MATCH (a:Award)-[:SET_ASIDE_FOR]->(s:SetAside) RETURN a.key AS f, s.code AS t"),
        ("PERFORMED_IN", "Award", "Place", "MATCH (a:Award)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(p:Place {level:'state'}) "
                                           "RETURN DISTINCT a.key AS f, p.key AS t"),
        ("LOCATED_IN", "Recipient", "Place", "MATCH (r:Recipient)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(p:Place {level:'state'}) "
                                             "RETURN DISTINCT r.key AS f, p.key AS t"),
    ]
    rels = []
    for t, fl, tl, cypher in groups:
        pairs = [[r["f"], r["t"]] for r in q(cypher) if r["f"] in keep[fl] and r["t"] in keep[tl]]
        rels.append({"type": t, "from": fl, "to": tl, "pairs": pairs})
    nodes = {k: [{p: v for p, v in n.items() if v is not None} for n in rows] for k, rows in nodes.items()}
    names = R.make_vocab(db)
    out = {
        "source": "store/teaming.rl", "data_as_of": R.DATA_AS_OF, "coverage": R.COVERAGE,
        "nodes": nodes, "rels": rels,
        "queries": {"matched": R.MATCHED, "sections": R.SECTIONS, "firm": R.FIRM, "sources": R.SOURCES},
        "method": R.METHOD, "empty": R.EMPTY, "vocab": R.VOCAB, "focus_titles": R.FOCUS_TITLES, "names": names,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    n_nodes = sum(len(v) for v in nodes.values())
    n_rels = sum(len(g["pairs"]) for g in rels)
    print(f"wrote {OUT.relative_to(ROOT)}: {n_nodes:,} nodes, {n_rels:,} relationships, {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
