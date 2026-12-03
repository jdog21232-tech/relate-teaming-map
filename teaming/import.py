#!/usr/bin/env python3
"""Load the USAspending sample from data/raw/ into the Relate single-file store store/teaming.rl.

Graph shape: see teaming/schema.md. Everything is de-duplicated in Python, then written in one
transaction with UNWIND batches, then counts are read back and checked against what we built
from the raw rows. Exits non-zero if any count is off.

Usage: python teaming/import.py [--raw data/raw] [--store store/teaming.rl] [--force]
"""
import argparse
import csv
import json
import re
import shutil
import sys
from pathlib import Path

import relate

BATCH = 500


def clean(v):
    v = (v or "").strip()
    return v or None


def money(v):
    v = clean(v)
    return float(v) if v is not None else None


def flag(v):
    v = clean(v)
    return {"t": True, "f": False}.get(v)


def year(v):
    v = clean(v)
    return int(v) if v else None


def read_csv(folder, manifest, prefix):
    """All rows of the files in one pull's MANIFEST.json that start with `prefix` (a large download is
    split into _1, _2, ... files). The manifest is the source of truth, so stale CSVs are never read."""
    rows = []
    for name in sorted(f["name"] for f in manifest["files"] if f["name"].startswith(prefix)):
        with open(folder / name, newline="", encoding="utf-8") as f:
            rows += list(csv.DictReader(f))
    return rows


def read_pulls(raw):
    """Prime and subaward rows from every pull under data/raw/ (see PULLS in fetch.py), de-duplicated
    by award key and subaward key, because the pulls overlap."""
    raw = Path(raw)
    manifests = sorted(raw.glob("*/MANIFEST.json")) or sorted(raw.glob("MANIFEST.json"))  # Day 1 layout
    if not manifests:
        sys.exit(f"no MANIFEST.json under {raw}; run teaming/fetch.py first")
    primes, subs = {}, {}
    for mpath in manifests:
        m = json.loads(mpath.read_text())
        use = m.get("use", ["primes", "subawards"])
        if "primes" in use:
            for r in read_csv(mpath.parent, m, "Contracts_PrimeAwardSummaries_"):
                primes.setdefault(r["contract_award_unique_key"].strip(), r)
        if "subawards" in use:
            for r in read_csv(mpath.parent, m, "Contracts_Subawards_"):
                subs.setdefault(sub_key(r), r)
        print(f"pull {m.get('pull', mpath.parent.name)}: uses {use}; primes so far {len(primes)}, subawards so far {len(subs)}")
    return list(primes.values()), list(subs.values())


def sub_key(r):
    return f'{clean(r["subaward_sam_report_id"])}:{clean(r["subaward_number"])}'


SMALL_WORDS = {"of", "the", "and", "for", "on", "in", "to", "a"}


def org_name(name):
    """Canonical display name for an agency or sub-agency. The prime file uses 'Department of the Air
    Force'; the subaward file uses 'DEPT OF THE AIR FORCE', 'MISSILE DEFENSE AGENCY (MDA)',
    'HOUSING AND URBAN DEVELOPMENT, DEPARTMENT OF' or 'Department of Defense (DOD)'. Keys are codes;
    this only fixes the name shown."""
    name = clean(name)
    if not name:
        return None
    name = re.sub(r"\s*\([A-Z0-9&.\- ]{2,12}\)$", "", name)                # trailing "(MDA)", "(HUD)"
    m = re.match(r"^(.*),\s*(DEPARTMENT OF|DEPT OF)( THE)?$", name, re.I)    # "X, DEPARTMENT OF"
    if m:
        name = f"Department of{' the' if m.group(3) else ''} {m.group(1)}"
    name = re.sub(r"^DEPT\.? OF ", "Department of ", name, flags=re.I)
    if name.isupper() or name.startswith("Department of ") and name[14:].isupper():
        words = name.split()
        name = " ".join(w.lower() if i and w.lower() in SMALL_WORDS else w.capitalize() for i, w in enumerate(words))
    return name


class Graph:
    """In-memory node and relationship sets, keyed so nothing is written twice."""

    def __init__(self):
        self.nodes = {}  # label -> key -> props
        self.rels = {}  # (type, from_label, to_label) -> set of (from_key, to_key)
        self.rel_props = {}

    def node(self, label, key, **props):
        if key is None:
            return None
        bucket = self.nodes.setdefault(label, {})
        cur = bucket.setdefault(key, {})
        for k, v in props.items():
            if v is None:
                continue
            if isinstance(v, bool):
                cur[k] = cur.get(k) is True or v  # a flag seen true once stays true
            else:
                cur.setdefault(k, v)  # first non-null value wins
        return key

    def rel(self, rtype, fl, fk, tl, tk):
        if fk is None or tk is None:
            return
        self.rels.setdefault((rtype, fl, tl), set()).add((fk, tk))


KEY_PROP = {"Agency": "code", "SubAgency": "code", "Office": "code", "NAICS": "code", "PSC": "code",
            "SetAside": "code", "Award": "key", "Recipient": "key", "Subaward": "key", "Place": "key"}


def place(g, state, county=None, state_name=None):
    state = clean(state)
    if not state:
        return None
    g.node("Place", state, level="state", state=state, name=clean(state_name) or state)
    county = clean(county)
    if not county:
        return state
    ck = f"{state}:{county.upper()}"
    g.node("Place", ck, level="county", state=state, county=county.upper(), name=f"{county.title()} County, {state}")
    g.rel("PART_OF", "Place", ck, "Place", state)
    return ck


def recipient(g, uei, name, **props):
    uei, name = clean(uei), clean(name)
    if not uei and not name:
        return None
    key = uei or "NAME:" + name.upper()
    return g.node("Recipient", key, uei=uei, name=name, **props)


def org(g, ag_code, ag_name, sub_code, sub_name, off_code, off_name):
    """Agency <- SubAgency <- Office. Returns (label, key) for the most specific level."""
    a = g.node("Agency", clean(ag_code), name=org_name(ag_name))
    s = g.node("SubAgency", clean(sub_code), name=org_name(sub_name))
    o = g.node("Office", clean(off_code), name=clean(off_name))
    g.rel("PART_OF", "SubAgency", s, "Agency", a)
    g.rel("PART_OF", "Office", o, "SubAgency", s)
    if o:
        return "Office", o
    return ("SubAgency", s) if s else ("Agency", a)


SUB_TYPES = {
    "WOMAN-OWNED BUSINESS": "woman_owned",
    "ECONOMICALLY DISADVANTAGED WOMEN-OWNED SMALL BUSINESS": "woman_owned",
    "VETERAN OWNED BUSINESS": "veteran_owned",
    "SERVICE DISABLED VETERAN OWNED": "sdvosb",
    "MINORITY-OWNED BUSINESS": "minority_owned",
}


def build(raw):
    g = Graph()
    primes, subs = read_pulls(raw)

    for r in primes:
        ak = clean(r["contract_award_unique_key"])
        g.node("Award", ak, piid=clean(r["award_id_piid"]), parent_piid=clean(r["parent_award_id_piid"]),
               description=clean(r["prime_award_base_transaction_description"]),
               obligated=money(r["total_obligated_amount"]), current_value=money(r["current_total_value_of_award"]),
               potential_value=money(r["potential_total_value_of_award"]),
               start_date=clean(r["period_of_performance_start_date"]),
               end_date=clean(r["period_of_performance_current_end_date"]),
               last_action_date=clean(r["award_latest_action_date"]),
               fy=year(r["award_latest_action_date_fiscal_year"]),
               award_type=clean(r["award_type"]), url=clean(r["usaspending_permalink"]), stub=False)
        lbl, ok = org(g, r["awarding_agency_code"], r["awarding_agency_name"], r["awarding_sub_agency_code"],
                      r["awarding_sub_agency_name"], r["awarding_office_code"], r["awarding_office_name"])
        g.rel("AWARDED_BY", "Award", ak, lbl, ok)

        size = clean(r["contracting_officers_determination_of_business_size_code"])
        rk = recipient(g, r["recipient_uei"], r["recipient_name"], parent_uei=clean(r["recipient_parent_uei"]),
                       parent_name=clean(r["recipient_parent_name"]), city=clean(r["recipient_city_name"]),
                       state=clean(r["recipient_state_code"]),
                       small_business={"S": True, "O": False}.get(size),
                       woman_owned=flag(r["woman_owned_business"]), veteran_owned=flag(r["veteran_owned_business"]),
                       sdvosb=flag(r["service_disabled_veteran_owned_business"]),
                       minority_owned=flag(r["minority_owned_business"]), sba_8a=flag(r["c8a_program_participant"]),
                       hubzone=flag(r["historically_underutilized_business_zone_hubzone_firm"]))
        g.rel("AWARDED_TO", "Award", ak, "Recipient", rk)
        g.rel("LOCATED_IN", "Recipient", rk, "Place",
              place(g, r["recipient_state_code"], r["recipient_county_name"], r["recipient_state_name"]))

        n = g.node("NAICS", clean(r["naics_code"]), description=clean(r["naics_description"]))
        g.rel("CLASSIFIED_AS", "Award", ak, "NAICS", n)
        p = g.node("PSC", clean(r["product_or_service_code"]), description=clean(r["product_or_service_code_description"]))
        g.rel("CLASSIFIED_AS", "Award", ak, "PSC", p)
        sa = g.node("SetAside", clean(r["type_of_set_aside_code"]), name=clean(r["type_of_set_aside"]))
        g.rel("SET_ASIDE_FOR", "Award", ak, "SetAside", sa)
        g.rel("PERFORMED_IN", "Award", ak, "Place",
              place(g, r["primary_place_of_performance_state_code"], r["primary_place_of_performance_county_name"],
                    r["primary_place_of_performance_state_name"]))

    # Stub primes: a subaward whose prime is not in the prime file (performed outside the 5 states, or
    # outside the NAICS / date scope). Subaward reports for one prime can disagree on the prime's office or
    # awardee (a DCMA office that administers it later, a novated contract), so a stub takes its prime fields
    # from its EARLIEST subaward report only: AWARDED_BY / AWARDED_TO describe the award event (the office that
    # awarded it, the firm that won it). This keeps exactly one AWARDED_BY and one AWARDED_TO per Award.
    # Day 2 data: 16 stubs had 2 offices, 9 had 2 awardees (5 of them the same firm under a new UEI).
    prime_keys = set(g.nodes.get("Award", {}))
    first = {}
    for r in subs:
        ak = clean(r["prime_award_unique_key"])
        if ak not in prime_keys:
            cur = first.get(ak)
            if cur is None or (r["subaward_action_date"] or "9999") < (cur["subaward_action_date"] or "9999"):
                first[ak] = r
    stubs = len(first)
    for ak, r in first.items():
        g.node("Award", ak, piid=clean(r["prime_award_piid"]), parent_piid=clean(r["prime_award_parent_piid"]),
               description=clean(r["prime_award_base_transaction_description"]),
               obligated=money(r["prime_award_amount"]),
               start_date=clean(r["prime_award_period_of_performance_start_date"]),
               end_date=clean(r["prime_award_period_of_performance_current_end_date"]),
               last_action_date=clean(r["prime_award_latest_action_date"]),
               fy=year(r["prime_award_latest_action_date_fiscal_year"]),
               url=f"https://www.usaspending.gov/award/{ak}/", stub=True)
        lbl, ok = org(g, r["prime_award_awarding_agency_code"], r["prime_award_awarding_agency_name"],
                      r["prime_award_awarding_sub_agency_code"], r["prime_award_awarding_sub_agency_name"],
                      r["prime_award_awarding_office_code"], r["prime_award_awarding_office_name"])
        g.rel("AWARDED_BY", "Award", ak, lbl, ok)
        pk = recipient(g, r["prime_awardee_uei"], r["prime_awardee_name"],
                       parent_uei=clean(r["prime_awardee_parent_uei"]),
                       parent_name=clean(r["prime_awardee_parent_name"]), city=clean(r["prime_awardee_city_name"]),
                       state=clean(r["prime_awardee_state_code"]))
        g.rel("AWARDED_TO", "Award", ak, "Recipient", pk)
        g.rel("LOCATED_IN", "Recipient", pk, "Place",
              place(g, r["prime_awardee_state_code"], r["prime_awardee_county_name"], r["prime_awardee_state_name"]))
        n = g.node("NAICS", clean(r["prime_award_naics_code"]), description=clean(r["prime_award_naics_description"]))
        g.rel("CLASSIFIED_AS", "Award", ak, "NAICS", n)
        g.rel("PERFORMED_IN", "Award", ak, "Place",
              place(g, r["prime_award_primary_place_of_performance_state_code"],
                    r["prime_award_primary_place_of_performance_county_name"],
                    r["prime_award_primary_place_of_performance_state_name"]))

    for r in subs:
        ak = clean(r["prime_award_unique_key"])
        sk = sub_key(r)
        g.node("Subaward", sk, number=clean(r["subaward_number"]), amount=money(r["subaward_amount"]),
               action_date=clean(r["subaward_action_date"]), fy=year(r["subaward_action_date_fiscal_year"]),
               description=clean(r["subaward_description"]))
        g.rel("HAS_SUBAWARD", "Award", ak, "Subaward", sk)
        types = set(t.strip() for t in (r["subawardee_business_types"] or "").split(",") if t.strip())
        flags = {SUB_TYPES[t]: True for t in types if t in SUB_TYPES}
        subk = recipient(g, r["subawardee_uei"], r["subawardee_name"], parent_uei=clean(r["subawardee_parent_uei"]),
                         parent_name=clean(r["subawardee_parent_name"]), city=clean(r["subawardee_city_name"]),
                         state=clean(r["subawardee_state_code"]), **flags)
        g.rel("SUBAWARDED_TO", "Subaward", sk, "Recipient", subk)
        g.rel("LOCATED_IN", "Recipient", subk, "Place",
              place(g, r["subawardee_state_code"], None, r["subawardee_state_name"]))
        g.rel("PERFORMED_IN", "Subaward", sk, "Place",
              place(g, r["subaward_primary_place_of_performance_state_code"], None,
                    r["subaward_primary_place_of_performance_state_name"]))

    return g, len(primes), len(subs), stubs


def chunks(xs, n=BATCH):
    xs = list(xs)
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


def write(g, store):
    db = relate.connect(str(store))
    for label, prop in KEY_PROP.items():
        db.execute(f"CREATE CONSTRAINT {label.lower()}_key IF NOT EXISTS FOR (n:{label}) REQUIRE n.{prop} IS UNIQUE")
    # One explicit transaction for all data. Note: db.execute("BEGIN") is a syntax error in
    # relate-db 1.5.0, so use the DB-API form (autocommit off, then commit/rollback).
    db.autocommit = False
    try:
        for label, bucket in g.nodes.items():
            prop = KEY_PROP[label]
            rows = [dict(props, **{prop: key}) for key, props in bucket.items()]
            for batch in chunks(rows):
                db.execute(f"UNWIND $rows AS row CREATE (n:{label}) SET n = row", {"rows": batch})
        for (rtype, fl, tl), pairs in g.rels.items():
            fp, tp = KEY_PROP[fl], KEY_PROP[tl]
            rows = [{"f": f, "t": t} for f, t in sorted(pairs)]
            for batch in chunks(rows):
                db.execute(f"UNWIND $rows AS row MATCH (a:{fl} {{{fp}: row.f}}), (b:{tl} {{{tp}: row.t}}) "
                           f"CREATE (a)-[:{rtype}]->(b)", {"rows": batch})
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.autocommit = True
    # Full-text indexes for "what I sell" matching (queries/t11, `teaming ask` shape what_i_sell).
    for name, label in FULLTEXT.items():
        db.execute(f"CREATE FULLTEXT INDEX {name} IF NOT EXISTS FOR (n:{label}) ON EACH [n.description]")
    return db


FULLTEXT = {"award_text": "Award", "subaward_text": "Subaward", "psc_text": "PSC", "naics_text": "NAICS"}

# Derived links, written by Cypher from the links above (so they can never disagree with the contract records):
# - TEAMED_WITH: prime firm -> sub firm, one link per pair, with how many subawards, awards and dollars connect them.
#   It turns the 4-hop contract chain into one hop, so "who can introduce me" and "who are my rivals" become short
#   paths over a network of 813 working relationships.
# - Family + IN_FAMILY: firms that report the same parent company (parent_uei), only where 2+ of them are in the graph.
# - Vehicle + UNDER: the umbrella contract (IDV: IDIQ, BPA, GWAC...) an order was placed under, from the award key
#   CONT_AWD_<piid>_<agency>_<parent piid>_<parent agency>, only where 2+ of our orders share it. Its key is USAspending's
#   own IDV id, so its url opens the umbrella contract page.
DERIVE = {
    "TEAMED_WITH": """MATCH (p:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WHERE p <> b
WITH p, b, count(DISTINCT s) AS subawards, count(DISTINCT a) AS awards, sum(coalesce(s.amount, 0.0)) AS dollars
CREATE (p)-[:TEAMED_WITH {subawards: subawards, awards: awards, dollars: dollars}]->(b)""",
    "Family": """MATCH (r:Recipient) WHERE r.parent_uei IS NOT NULL
WITH r.parent_uei AS pu, collect(r) AS members, max(r.parent_name) AS pname
WHERE size(members) >= 2
CREATE (f:Family {key: pu, uei: pu, name: coalesce(pname, pu), members: size(members)})
WITH f, members UNWIND members AS m CREATE (m)-[:IN_FAMILY]->(f)""",
    "Vehicle": """MATCH (a:Award) WHERE a.parent_piid IS NOT NULL AND size(split(a.key, '_')) = 6
WITH 'CONT_IDV_' + split(a.key, '_')[4] + '_' + split(a.key, '_')[5] AS vk, a.parent_piid AS piid, collect(a) AS orders
WHERE size(orders) >= 2
CREATE (v:Vehicle {key: vk, piid: piid, orders: size(orders), url: 'https://www.usaspending.gov/award/' + vk + '/'})
WITH v, orders UNWIND orders AS o CREATE (o)-[:UNDER]->(v)""",
}


def derive(db):
    db.execute("CREATE CONSTRAINT family_key IF NOT EXISTS FOR (n:Family) REQUIRE n.key IS UNIQUE")
    db.execute("CREATE CONSTRAINT vehicle_key IF NOT EXISTS FOR (n:Vehicle) REQUIRE n.key IS UNIQUE")
    for q in DERIVE.values():
        db.execute(q)


def verify(db, g, n_primes, n_subs):
    ok = True
    print("\nNodes (expected = built from raw rows):")
    for label, bucket in sorted(g.nodes.items()):
        got = db.execute(f"MATCH (n:{label}) RETURN count(n) AS c").single()["c"]
        ok &= got == len(bucket)
        print(f"  {label:<10} {got:>6}  expected {len(bucket):>6}  {'OK' if got == len(bucket) else 'MISMATCH'}")
    print("Relationships:")
    for (rtype, fl, tl), pairs in sorted(g.rels.items()):
        got = db.execute(f"MATCH (:{fl})-[r:{rtype}]->(:{tl}) RETURN count(r) AS c").single()["c"]
        ok &= got == len(pairs)
        print(f"  {fl}-[{rtype}]->{tl:<10} {got:>6}  expected {len(pairs):>6}  {'OK' if got == len(pairs) else 'MISMATCH'}")
    # Raw-row checks: every prime row is one non-stub Award, every subaward row is one Subaward.
    real = db.execute("MATCH (a:Award {stub:false}) RETURN count(a) AS c").single()["c"]
    subs = db.execute("MATCH (:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(:Recipient) "
                      "RETURN count(DISTINCT s) AS c").single()["c"]
    print(f"Raw rows: prime rows {n_primes} -> non-stub Award {real}; subaward rows {n_subs} -> linked Subaward {subs}")
    ok &= real == n_primes and subs == n_subs
    # Structural checks (HANDOFF issue 3, schema "Path tip"): every Award, stubs included, has exactly one
    # AWARDED_BY and one AWARDED_TO, and rolls up to an Agency.
    checks = {
        "Awards without exactly one AWARDED_BY": "MATCH (a:Award) WHERE COUNT { (a)-[:AWARDED_BY]->() } <> 1 RETURN count(a) AS c",
        "Awards without exactly one AWARDED_TO": "MATCH (a:Award) WHERE COUNT { (a)-[:AWARDED_TO]->() } <> 1 RETURN count(a) AS c",
        "Awards that do not reach an Agency": "MATCH (a:Award) WHERE NOT EXISTS { (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(:Agency) } RETURN count(a) AS c",
        # HANDOFF issue 2: names come from the prime file or org_name(); no subaward-file spellings left.
        "Agency/SubAgency names in subaward-file spelling": "MATCH (n) WHERE (n:Agency OR n:SubAgency) AND "
            "(n.name = toUpper(n.name) OR n.name =~ '.*\\\\([A-Z]{2,}\\\\)$' OR n.name STARTS WITH 'DEPT') RETURN count(n) AS c",
    }
    for name, label in FULLTEXT.items():  # each full-text index exists and finds something
        checks[f"Full-text index {name} returns no hits for 'services'"] = (
            f"MATCH (n:{label}) SEARCH n IN (FULLTEXT INDEX {name} FOR 'services' LIMIT 1) "
            "WITH count(n) AS hits RETURN CASE WHEN hits > 0 THEN 0 ELSE 1 END AS c")
    # Derived links match the chains they summarize.
    checks["Prime-sub pairs without exactly one TEAMED_WITH"] = (
        "MATCH (p:Recipient)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(b:Recipient) WHERE p <> b "
        "WITH DISTINCT p, b WHERE COUNT { (p)-[:TEAMED_WITH]->(b) } <> 1 RETURN count(*) AS c")
    checks["TEAMED_WITH links with no contract chain behind them"] = (
        "MATCH (p)-[:TEAMED_WITH]->(b) WHERE NOT EXISTS { (p)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(b) } "
        "RETURN count(*) AS c")
    checks["Family members with a different parent_uei"] = (
        "MATCH (r:Recipient)-[:IN_FAMILY]->(f:Family) WHERE r.parent_uei <> f.uei RETURN count(r) AS c")
    checks["Orders under a Vehicle with a different parent_piid"] = (
        "MATCH (a:Award)-[:UNDER]->(v:Vehicle) WHERE a.parent_piid <> v.piid RETURN count(a) AS c")
    checks["Vehicles whose order count does not match their UNDER links"] = (
        "MATCH (v:Vehicle) WHERE COUNT { (v)<-[:UNDER]-(:Award) } <> v.orders OR v.orders < 2 RETURN count(v) AS c")
    checks["Awards under more than one Vehicle"] = (
        "MATCH (a:Award) WHERE COUNT { (a)-[:UNDER]->(:Vehicle) } > 1 RETURN count(a) AS c")
    for label, q in checks.items():
        bad = db.execute(q).single()["c"]
        ok &= bad == 0
        print(f"  {label}: {bad}  {'OK' if bad == 0 else 'FAIL'}")
    return ok


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="data/raw")
    ap.add_argument("--store", default="store/teaming.rl")
    ap.add_argument("--force", action="store_true", help="replace an existing store")
    args = ap.parse_args()
    store = Path(args.store)
    if store.exists():
        if not args.force:
            sys.exit(f"{store} exists; pass --force to rebuild it")
        shutil.rmtree(store) if store.is_dir() else store.unlink()
    store.parent.mkdir(parents=True, exist_ok=True)

    g, n_primes, n_subs, stubs = build(args.raw)
    print(f"built from raw: {n_primes} distinct prime rows, {n_subs} distinct subaward rows, {stubs} stub prime awards")
    db = write(g, store)
    derive(db)
    ok = verify(db, g, n_primes, n_subs)
    db.close()
    print(f"\nstore: {store} ({store.stat().st_size / 1e6:.1f} MB)" if store.is_file() else f"\nstore: {store}")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
