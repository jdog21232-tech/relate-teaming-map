#!/usr/bin/env python3
"""Export the teaming slice of store/teaming.rl to web/data/slice.json for the browser view.

Relate's WASM build cannot open a .rl file (it runs `:memory:`, or OPFS in a worker), so the page loads this
slice into an in-memory Relate database in the browser. The slice is every prime -> sub chain in the graph:
Agency <- SubAgency <- Office <- Award -> Subaward -> Recipient (sub), Award -> Recipient (prime), and each
firm's home state. Award NAICS / PSC / set-aside codes are folded into award properties and long text is cut to
180 characters to keep it small. The derived TEAMED_WITH links and Family
nodes are not exported: the page builds them after loading with the same Cypher as teaming/import.py (DERIVE).

Usage: python web/export_slice.py   (re-run after teaming/import.py)
"""
import json
from pathlib import Path

import relate

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "data" / "slice.json"


def main():
    db = relate.connect(str(ROOT / "store" / "teaming.rl"), read_only=True)
    q = db.execute
    nodes = {
        "Award": q("MATCH (a:Award) WHERE EXISTS { (a)-[:HAS_SUBAWARD]->() } "
                   "OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(n:NAICS) OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(c:PSC) "
                   "OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(sa:SetAside) "
                   "RETURN a.key AS key, a.piid AS piid, a.obligated AS obligated, a.stub AS stub, a.url AS url, "
                   "a.award_type AS award_type, a.description AS description, a.start_date AS start_date, a.end_date AS end_date, "
                   "a.potential_value AS potential_value, a.parent_piid AS parent_piid, "
                   "n.code + ' ' + n.description AS naics, c.code + ' ' + c.description AS psc, sa.name AS set_aside").data(),
        "Subaward": q("MATCH (s:Subaward) RETURN s.key AS key, s.number AS number, s.amount AS amount, s.fy AS fy, "
                      "s.action_date AS action_date, s.description AS description").data(),
        "Recipient": q("MATCH (r:Recipient) WHERE EXISTS { (r)<-[:SUBAWARDED_TO]-() } "
                       "OR EXISTS { (r)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->() } "
                       "RETURN r.key AS key, r.name AS name, r.uei AS uei, r.woman_owned AS woman_owned, "
                       "r.veteran_owned AS veteran_owned, r.small_business AS small_business, "
                       "r.parent_uei AS parent_uei, r.parent_name AS parent_name, r.city AS city, r.state AS state, "
                       "r.hubzone AS hubzone, r.sba_8a AS sba_8a, r.sdvosb AS sdvosb, r.minority_owned AS minority_owned").data(),
        "Office": q("MATCH (o:Office)<-[:AWARDED_BY]-(a:Award) WHERE EXISTS { (a)-[:HAS_SUBAWARD]->() } "
                    "RETURN DISTINCT o.code AS key, o.name AS name").data(),
        "SubAgency": q("MATCH (s:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award) WHERE EXISTS { (a)-[:HAS_SUBAWARD]->() } "
                       "RETURN DISTINCT s.code AS key, s.name AS name").data(),
        "Agency": q("MATCH (g:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award) "
                    "WHERE EXISTS { (a)-[:HAS_SUBAWARD]->() } RETURN DISTINCT g.code AS key, g.name AS name").data(),
        "Place": q("MATCH (p:Place {level:'state'}) RETURN p.key AS key, p.name AS name, p.level AS level").data(),
    }
    keep = {label: {n["key"] for n in rows} for label, rows in nodes.items()}
    # (type, from label, to label, query): the same relationship names as teaming/schema.md.
    groups = [
        ("AWARDED_BY", "Award", "Office", "MATCH (a:Award)-[:AWARDED_BY]->(o:Office) RETURN a.key AS f, o.code AS t"),
        ("PART_OF", "Office", "SubAgency", "MATCH (o:Office)-[:PART_OF]->(s:SubAgency) RETURN o.code AS f, s.code AS t"),
        ("PART_OF", "SubAgency", "Agency", "MATCH (s:SubAgency)-[:PART_OF]->(g:Agency) RETURN s.code AS f, g.code AS t"),
        ("AWARDED_TO", "Award", "Recipient", "MATCH (a:Award)-[:AWARDED_TO]->(r:Recipient) RETURN a.key AS f, r.key AS t"),
        ("HAS_SUBAWARD", "Award", "Subaward", "MATCH (a:Award)-[:HAS_SUBAWARD]->(s:Subaward) RETURN a.key AS f, s.key AS t"),
        ("SUBAWARDED_TO", "Subaward", "Recipient", "MATCH (s:Subaward)-[:SUBAWARDED_TO]->(r:Recipient) RETURN s.key AS f, r.key AS t"),
        # A firm's home state (county edges in the store are rolled up to the state here).
        ("LOCATED_IN", "Recipient", "Place", "MATCH (r:Recipient)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(p:Place {level:'state'}) "
                                             "RETURN DISTINCT r.key AS f, p.key AS t"),
    ]
    out_rels = []
    for t, fl, tl, cypher in groups:
        pairs = [[r["f"], r["t"]] for r in q(cypher).data() if r["f"] in keep[fl] and r["t"] in keep[tl]]
        out_rels.append({"type": t, "from": fl, "to": tl, "pairs": pairs})
    # Drop nulls (and false flags) so the browser's `SET n = row` writes only real properties; long free text is cut.
    def tidy(v):
        if isinstance(v, str) and len(v) > 180:
            return v[:177].rstrip() + "..."
        return v
    nodes = {k: [{p: tidy(v) for p, v in n.items() if v is not None and v is not False or p == "stub"} for n in rows]
             for k, rows in nodes.items()}
    slice_ = {"source": "store/teaming.rl", "nodes": nodes, "rels": out_rels}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(slice_, separators=(",", ":")))
    n_nodes = sum(len(v) for v in nodes.values())
    n_rels = sum(len(g["pairs"]) for g in out_rels)
    print(f"wrote {OUT.relative_to(ROOT)}: {n_nodes:,} nodes, {n_rels:,} relationships, {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
