"""`teaming ask`: answer a plain-English federal-contracting question from store/teaming.rl, with the path.

No LLM and no key. Three steps, all visible with --explain:
1. Entities are looked up in the graph itself: states, NAICS codes, set-asides, agencies / sub-agencies
   (by name), and firms (by normalized name, so every UEI of a firm is included).
2. A small rule router picks one of the question shapes in INTENTS from the question's wording.
3. That shape's Cypher runs read-only. The answer and one proof path per answer row are printed.

Scope: `--scope all` (default) uses the whole graph. `--scope eval` applies the eval's scope (IT prime NAICS,
place of performance in the 5 states) whenever the question does not name its own, as eval/questions.yaml says.
"""
import json
import re
import time
from pathlib import Path

import relate

def default_store():
    """$TEAMING_STORE, else ./store/teaming.rl (run from the repo), else the copy next to this package."""
    import os
    for c in (os.environ.get("TEAMING_STORE"), Path.cwd() / "store" / "teaming.rl",
              Path(__file__).resolve().parent.parent / "store" / "teaming.rl"):
        if c and Path(c).exists():
            return Path(c)
    raise SystemExit("store/teaming.rl not found: run from the repo folder or set TEAMING_STORE")
FIVE = ["SD", "MN", "IA", "NE", "ND"]
IT_NAICS = ["541511", "541512", "541519"]
STATE_NAMES = {"south dakota": "SD", "north dakota": "ND", "minnesota": "MN", "iowa": "IA", "nebraska": "NE"}
SUFFIXES = {"INC", "INCORPORATED", "LLC", "LLP", "LP", "LTD", "CO", "CORP", "CORPORATION", "COMPANY", "THE"}
MILITARY = {"army", "navy"}


def norm_name(s):
    s = re.sub(r"\([^)]*\)", " ", s.upper())
    s = re.sub(r"[^A-Z0-9 ]", " ", s.replace("L.L.C.", "LLC").replace("&", " AND "))
    words = s.split()
    while len(words) > 1 and words[-1] in SUFFIXES:
        words.pop()
    return " ".join(words)


class Vocab:
    """Names the router can recognize, read once from the store."""

    def __init__(self, db):
        self.orgs = []  # (alias, label, code, name)
        for label in ("SubAgency", "Agency"):
            for r in db.execute(f"MATCH (n:{label}) RETURN n.code AS code, n.name AS name").data():
                name = r["name"] or ""
                low = name.lower()
                aliases = {low}
                short = re.sub(r"^(u\.s\. )?department of (the )?", "", low)
                if short != low and (len(short.split()) >= 2 or short in MILITARY):
                    aliases.add(short)
                for a in aliases:
                    self.orgs.append((a, label, r["code"], name))
        self.firms = {}  # normalized name -> list of recipient keys
        for r in db.execute("MATCH (r:Recipient) RETURN r.key AS key, r.name AS name").data():
            n = norm_name(r["name"] or "")
            if len(n.split()) >= 2 and len(n) >= 8:
                self.firms.setdefault(n, []).append(r["key"])
        self.set_asides = db.execute("MATCH (s:SetAside) RETURN s.code AS code, s.name AS name").data()


def entities(q, vocab):
    e = {"pop": [], "home": [], "naics": re.findall(r"\b\d{6}\b", q), "org": None, "firm": None, "set_aside": [],
         "term": None, "firms": []}
    # "What I sell": a quoted phrase, or the words after "I sell" / "we sell" / "we provide" / "we do".
    m = re.search(r'"([^"]{3,})"', q) or re.search(
        r"\b(?:i|we)\s+(?:sell|provide|offer|do)\s+(.+?)(?:\s+(?:in|to|for)\s+[A-Z]|[.?,;]|$)", q, re.I)
    if m:
        e["term"] = m.group(1).strip()
    low = q.lower()
    # States: names, or 2-letter codes in capitals. "based in X" / "X-based" means the firm's home state.
    mentions = [(m.start(), code) for name, code in STATE_NAMES.items() for m in re.finditer(name, low)]
    mentions += [(m.start(), m.group(0)) for m in re.finditer(r"\b(SD|MN|IA|NE|ND)\b", q)]
    for pos, code in sorted(mentions):
        tail = low[pos:pos + 25]
        head = low[max(0, pos - 15):pos]
        kind = "home" if re.match(r"[a-z ]*-based", tail) or "based in" in head else "pop"
        if code not in e[kind]:
            e[kind].append(code)
    if "five states" in low or "5 states" in low:
        e["pop"] = e["pop"] or list(FIVE)
    # Agency / sub-agency: longest name found as whole words; a sub-agency wins a tie.
    best = None
    for alias, label, code, name in vocab.orgs:
        if re.search(r"\b" + re.escape(alias) + r"\b", low):
            key = (len(alias), label == "SubAgency")
            if best is None or key > best[0]:
                best = (key, label, code, name)
    if best:
        e["org"] = {"label": best[1], "code": best[2], "name": best[3]}
    # Firm: longest normalized firm name found in the normalized question.
    nq = " " + norm_name(q) + " "
    hits = [n for n in vocab.firms if " " + n + " " in nq]
    if hits:
        n = max(hits, key=len)
        e["firm"] = {"name": n, "keys": vocab.firms[n]}
        taken, found = [], []  # every firm named, longest first, no overlaps, then in reading order
        for h in sorted(hits, key=len, reverse=True):
            i = nq.find(" " + h + " ")
            span = (i, i + len(h) + 2)
            if all(span[1] <= a or span[0] >= b for a, b in taken):
                taken.append(span); found.append((i, h))
        e["firms"] = [{"name": h, "keys": vocab.firms[h]} for _, h in sorted(found)]
    # Set-aside: a code in brackets, or a set-aside name word (HUBZone, 8(a), woman-owned, veteran).
    for s in vocab.set_asides:
        if f"({s['code']})".lower() in low:
            e["set_aside"].append(s["code"])
    if not e["set_aside"]:
        for word in ("hubzone", "8(a)", "women-owned", "woman-owned", "veteran"):
            if word in low and "set-aside" in low:
                e["set_aside"] += [s["code"] for s in vocab.set_asides
                                   if word.replace("(", "").replace(")", "").replace("-owned", "") in (s["name"] or "").lower()
                                   .replace("(", "").replace(")", "")]
    return e


# ---------------------------------------------------------------- Cypher building blocks

def org_where(award="a"):
    """Filter the award to the named buyer. A WHERE clause, not a pattern: the chain already uses the award's
    AWARDED_BY relationship, and one MATCH may not use the same relationship twice."""
    return (f"($org_sub IS NULL OR EXISTS {{ ({award})-[:AWARDED_BY]->(:Office)-[:PART_OF]->(:SubAgency {{code:$org_sub}}) }}) "
            f"AND ($org_ag IS NULL OR EXISTS {{ ({award})-[:AWARDED_BY]->()-[:PART_OF*1..2]->(:Agency {{code:$org_ag}}) }})")


def naics_where(var="a"):
    return f"($naics IS NULL OR EXISTS {{ ({var})-[:CLASSIFIED_AS]->(nc:NAICS) WHERE nc.code IN $naics }})"


def pop_where(var, param):
    return f"(${param} IS NULL OR EXISTS {{ ({var})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(pl:Place) WHERE pl.key IN ${param} }})"


def home_where(var, param="home"):
    return f"EXISTS {{ ({var})-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(hp:Place) WHERE hp.key IN ${param} }}"


PRIME = "(a:Award {stub:false})"
PATH = "[x IN nodes(p) | coalesce(x.name, x.piid, x.number)] AS path"
CHAIN = ("p = (:Agency)<-[:PART_OF]-(sa:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)"
         "-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)")
PRIME_PATH = "p = (:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award {stub:false})-[:AWARDED_TO]->(r:Recipient)"


def top_prime(e, by_dollars):
    agg = "sum(a.obligated)" if by_dollars else "count(DISTINCT a)"
    return (f"MATCH {PRIME_PATH} WHERE {naics_where()} AND {pop_where('a', 'prime_pop')} "
            f"WITH r, {agg} AS n, collect(p)[0] AS p RETURN r.name AS answer, n AS measure, {PATH} "
            "ORDER BY measure DESC LIMIT 1")


# "Firms like mine": a 0-1 fingerprint per firm at query time, ranked with vector.similarity.cosine, then the graph
# walks from each lookalike to the primes that already sub to it. Same text as queries/t13_firms_like_mine.cypher
# (tests/test_lookalike.py keeps them equal); the comments there explain the 17 numbers.
NAICS_DIMS = ["541511", "541512", "541519", "518210", "541330", "541611", "541690", "561210"]
AGENCY_DIMS = ["097", "075", "047", "036", "014", "012"]  # DoD, HHS, GSA, VA, Interior, USDA: the 6 biggest buyers here
LOOKALIKE = """MATCH (r:Recipient)
CALL {
  WITH r MATCH (r)<-[:AWARDED_TO]-(a:Award) RETURN a, a.obligated AS amt, 1 AS prime
  UNION ALL
  WITH r MATCH (r)<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award) RETURN a, s.amount AS amt, 0 AS prime
}
OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(nc:NAICS)
OPTIONAL MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)
WITH CASE WHEN r.key IN $firm THEN '' ELSE toUpper(r.name) END AS fid, r, amt, prime, nc.code AS naics, ag.code AS agency
WITH fid, collect(DISTINCT r) AS rs, collect(DISTINCT r.name)[0] AS name, count(*) AS n, sum(prime) AS primes,
     avg(coalesce(amt, 0.0)) AS avg_amt, collect(naics) AS naics, collect(agency) AS agencies
WITH fid, rs, name, n, primes,
     [c IN $naics_dims | toFloat(size([x IN naics WHERE x = c])) / n] +
     [c IN $agency_dims | toFloat(size([x IN agencies WHERE x = c])) / n] +
     [toFloat(primes) / n,
      CASE WHEN avg_amt <= 1 THEN 0.0 WHEN log10(avg_amt) / 9 > 1 THEN 1.0 ELSE log10(avg_amt) / 9 END,
      CASE WHEN log10(1 + n) / 3 > 1 THEN 1.0 ELSE log10(1 + n) / 3 END] AS fp
WITH collect({fid: fid, rs: rs, name: name, fp: fp, subs: n - primes}) AS firms
WITH [f IN firms WHERE f.fid = ''][0] AS me, firms
UNWIND firms AS other
WITH me, other WHERE other.fid <> '' AND other.subs > 0
WITH me, other, vector.similarity.cosine(me.fp, other.fp) AS sim
ORDER BY sim DESC LIMIT $k
UNWIND other.rs AS look
MATCH p = (:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(look)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WHERE NOT prime.key IN $firm
WITH prime.name AS prime, other.name AS lookalike, round(sim * 1000) / 1000 AS similarity, s, p,
     EXISTS { (prime)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(m:Recipient) WHERE m.key IN $firm } AS yours
WITH prime, lookalike, similarity, count(DISTINCT s) AS subawards, collect(p)[0] AS p, max(CASE WHEN yours THEN 1 ELSE 0 END) = 1 AS already_subs_to_you
RETURN prime AS answer, lookalike AS partner, subawards AS measure,
       ['like your firm: ' + toString(similarity)] + CASE WHEN already_subs_to_you THEN ['already subs to you'] ELSE [] END AS detail,
       [x IN nodes(p) | coalesce(x.name, x.piid, x.number)] AS path
ORDER BY similarity DESC, measure DESC, answer
LIMIT 25"""


# Teaming network questions. TEAMED_WITH is written at import from the contract chain
# prime <-AWARDED_TO- award -HAS_SUBAWARD-> subaward -SUBAWARDED_TO-> sub, with the subaward count and dollars on it.
WARM_INTROS = """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH p = (me)<-[:TEAMED_WITH]-(mine:Recipient)-[:TEAMED_WITH]->(peer:Recipient)<-[:TEAMED_WITH]-(target:Recipient)
WHERE NOT peer.key IN $firm AND NOT target.key IN $firm AND target <> mine
  AND NOT EXISTS { (target)-[:TEAMED_WITH]->(m2:Recipient) WHERE m2.key IN $firm }
  AND NOT EXISTS { (me)<-[:TEAMED_WITH]-(x:Recipient) WHERE toUpper(replace(replace(x.name, '.', ''), ',', '')) = toUpper(replace(replace(target.name, '.', ''), ',', ''))
                   OR EXISTS { (x)-[:IN_FAMILY]->(:Family)<-[:IN_FAMILY]-(target) } }
WITH target, count(DISTINCT peer) AS introducers, collect(DISTINCT peer.name)[0..3] AS via, collect(p)[0] AS p
RETURN target.name AS answer, introducers AS measure, ['ask: ' + via[0]] + CASE WHEN size(via) > 1 THEN ['or ' + via[1]] ELSE [] END AS detail,
       [x IN nodes(p) | x.name] AS path
ORDER BY measure DESC, answer LIMIT 15"""
INTRO_PATH = """MATCH (me:Recipient) WHERE me.key IN $me
MATCH (t:Recipient) WHERE t.key IN $target
MATCH p = shortestPath((me)-[:TEAMED_WITH*..6]-(t))
WITH t, p ORDER BY length(p) LIMIT 1
RETURN t.name AS answer, length(p) AS measure,
       ['via: ' + reduce(acc = '', x IN nodes(p)[1..-1] | acc + CASE WHEN acc = '' THEN '' ELSE ', then ' END + x.name)] AS detail, [x IN nodes(p) | x.name] AS path"""
RIVALS = """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH p = (me)<-[:TEAMED_WITH]-(prime:Recipient)-[:TEAMED_WITH]->(rival:Recipient)
WHERE NOT rival.key IN $firm
WITH rival, count(DISTINCT prime) AS shared, collect(DISTINCT prime.name)[0..3] AS primes, collect(p)[0] AS p
RETURN rival.name AS answer, shared AS measure, primes AS detail, [x IN nodes(p) | x.name] AS path
ORDER BY measure DESC, answer LIMIT 15"""
# A big company often files under several UEIs (Lockheed Martin has 8 business units here), so every member is
# listed with its home town, including units that share the firm's name.
FAMILY = """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)-[:IN_FAMILY]->(f:Family)<-[:IN_FAMILY]-(m:Recipient)
WITH f, m, collect(DISTINCT me)[0] AS me,
     COUNT { (m)<-[:AWARDED_TO]-(:Award) } AS primes, COUNT { (m)<-[:SUBAWARDED_TO]-(:Subaward) } AS subs,
     COUNT { (m)-[:TEAMED_WITH]->(:Recipient) } AS partners
WITH f, m, me, primes, subs, partners, m.name + ' (' + coalesce(m.city + ', ', '') + coalesce(m.state, '?') + ')' AS unit
RETURN unit AS answer, primes AS measure,
       [toString(primes) + ' prime awards', toString(subs) + ' subawards won', 'subs to ' + toString(partners) + ' firms'] AS detail,
       [me.name, 'family: ' + f.name, unit] AS path
ORDER BY measure DESC, answer"""

# Umbrella contracts (Vehicle, derived at import from the award key): a sub that already works one order under an IDIQ or
# BPA can pitch the same prime for the other orders under it. Lists the umbrellas and how many orders it has not worked yet.
UMBRELLA_LEADS = """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(mine:Award)-[:UNDER]->(v:Vehicle)
WITH DISTINCT me, v, mine
MATCH (v)<-[:UNDER]-(o:Award)-[:AWARDED_TO]->(pr:Recipient)
WHERE NOT EXISTS { (o)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(m2:Recipient) WHERE m2.key IN $firm }
WITH me, v, pr, collect(DISTINCT mine.piid)[0] AS via, collect(DISTINCT o) AS os
WITH me, v, pr, via, os, reduce(t = 0.0, x IN os | t + coalesce(x.obligated, 0.0)) AS dollars
RETURN v.piid AS answer, size(os) AS measure,
       ['prime: ' + pr.name, 'you already sub on order ' + via, '$' + toString(toInteger(dollars)) + ' obligated on the others'] AS detail,
       [me.name, 'order ' + via, 'umbrella ' + v.piid, toString(size(os)) + ' other orders'] AS path
ORDER BY measure DESC, answer LIMIT 15"""


INTENTS = {
    # --- "what I sell" (full-text index over descriptions, then the graph)
    "what_i_sell_buyers": ("set", "Buyers of work matching your words, and who wins it", lambda e: (
        "MATCH (a:Award) SEARCH a IN (FULLTEXT INDEX award_text FOR $term LIMIT 300) "
        f"WITH a WHERE {pop_where('a', 'prime_pop')} AND {naics_where()} "
        "MATCH p = (:Agency)<-[:PART_OF]-(sa:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a)-[:AWARDED_TO]->(r:Recipient) "
        "WITH sa, count(DISTINCT a) AS n, collect(DISTINCT r.name)[0..4] AS detail, collect(p)[0] AS p "
        f"RETURN sa.name AS answer, n AS measure, detail, {PATH} ORDER BY measure DESC LIMIT 15")),
    "what_i_sell_primes": ("set", "Primes that sub out work matching your words", lambda e: (
        "MATCH (s:Subaward) SEARCH s IN (FULLTEXT INDEX subaward_text FOR $term LIMIT 500) "
        "MATCH p = (:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s)-[:SUBAWARDED_TO]->(sub:Recipient) "
        "WHERE ($home IS NULL OR EXISTS { (sub)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(hp:Place) WHERE hp.key IN $home }) "
        "MATCH (a)-[:AWARDED_TO]->(prime:Recipient) "
        "WITH prime, count(DISTINCT s) AS n, collect(DISTINCT sub.name)[0..4] AS detail, collect(p)[0] AS p "
        f"RETURN prime.name AS answer, n AS measure, detail, {PATH} ORDER BY measure DESC LIMIT 15")),
    # --- one hop
    "top_prime_by_count": ("single", "Firm with the most prime awards", lambda e: top_prime(e, False)),
    "top_prime_by_dollars": ("single", "Firm with the most dollars obligated", lambda e: top_prime(e, True)),
    "top_buyer_subagency": ("single", "Sub-agency with the most prime awards", lambda e: (
        "MATCH p = (sa:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award {stub:false})-[:AWARDED_TO]->(:Recipient) "
        f"WHERE {naics_where()} AND {pop_where('a', 'prime_pop')} "
        f"WITH sa, count(DISTINCT a) AS n, collect(p)[0] AS p RETURN sa.name AS answer, n AS measure, {PATH} "
        "ORDER BY measure DESC LIMIT 1")),
    "set_aside_winners": ("set", "Winners of set-aside awards", lambda e: (
        f"MATCH {PRIME_PATH}, (a)-[:SET_ASIDE_FOR]->(sa:SetAside) WHERE sa.code IN $set_aside AND {naics_where()} "
        f"AND {pop_where('a', 'prime_pop')} WITH r, count(DISTINCT a) AS n, collect(p)[0] AS p "
        f"RETURN r.name AS answer, n AS measure, {PATH} ORDER BY measure DESC")),
    "buying_departments": ("set", "Departments that bought it", lambda e: (
        f"MATCH {PRIME_PATH} WHERE {naics_where()} AND {pop_where('a', 'prime_pop')} "
        f"WITH ag, count(DISTINCT a) AS n, collect(p)[0] AS p RETURN ag.name AS answer, n AS measure, {PATH} "
        "ORDER BY measure DESC").replace("p = (:Agency)", "p = (ag:Agency)")),
    "top_sub_by_count": ("single", "Firm with the most subawards", lambda e: (
        f"MATCH {CHAIN} WHERE {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH sub, count(DISTINCT s) AS n, collect(p)[0] AS p RETURN sub.name AS answer, n AS measure, {PATH} "
        "ORDER BY measure DESC LIMIT 1")),
    # --- two hops
    "primes_subbing": ("set", "Primes that subcontract, and to whom", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) "
        f"WHERE {org_where()} AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH prime, sub, count(DISTINCT s) AS n, collect(p)[0] AS p "
        f"RETURN prime.name AS answer, sub.name AS partner, n AS measure, {PATH} ORDER BY measure DESC, answer")),
    "subs_on_buyer": ("set", "Subcontractors on this buyer's awards", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) "
        f"WHERE {org_where()} AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH prime, sub, count(DISTINCT s) AS n, collect(p)[0] AS p "
        f"RETURN sub.name AS answer, prime.name AS partner, n AS measure, {PATH} ORDER BY measure DESC, answer")),
    "primes_in_both_states": ("set", "Firms with prime awards in both states", lambda e: (
        "MATCH (r:Recipient) "
        "WHERE EXISTS { (r)<-[:AWARDED_TO]-(a:Award {stub:false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:$s1}) "
        f"WHERE {naics_where()} }} "
        "AND EXISTS { (r)<-[:AWARDED_TO]-(a:Award {stub:false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:$s2}) "
        f"WHERE {naics_where()} }} "
        "CALL { WITH r MATCH p = (st:Place)<-[:PART_OF*0..1]-(:Place)<-[:PERFORMED_IN]-(:Award {stub:false})-[:AWARDED_TO]->(r) "
        "WHERE st.key IN [$s1, $s2] RETURN p LIMIT 1 } "
        f"RETURN r.name AS answer, {PATH} ORDER BY answer")),
    "prime_and_sub_firms": ("set", "Firms that are both prime and subcontractor", lambda e: (
        f"MATCH (r:Recipient) WHERE EXISTS {{ (r)<-[:AWARDED_TO]-(a:Award {{stub:false}}) WHERE {naics_where()} AND {pop_where('a', 'prime_pop')} }} "
        f"AND EXISTS {{ (r)<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award) WHERE {naics_where()} AND {pop_where('s', 'sub_pop')} }} "
        "CALL { WITH r MATCH p = (:Award {stub:false})-[:AWARDED_TO]->(r)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(:Award) "
        "RETURN p LIMIT 1 } "
        f"RETURN r.name AS answer, {PATH} ORDER BY answer")),
    "primes_for_sub_firm": ("set", "Primes this firm subcontracts under", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) WHERE {org_where()} AND sub.key IN $firm "
        f"AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH prime, count(DISTINCT s) AS n, collect(p)[0] AS p RETURN prime.name AS answer, n AS measure, {PATH} "
        "ORDER BY measure DESC")),
    "subs_of_prime_firm": ("set", "Subcontractors under this prime", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) WHERE {org_where()} AND prime.key IN $firm "
        f"AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH sub, collect(DISTINCT sa.name) AS buyers, count(DISTINCT s) AS n, collect(p)[0] AS p "
        f"RETURN sub.name AS answer, buyers AS detail, n AS measure, {PATH} ORDER BY measure DESC")),
    # --- three hops and more
    "primes_subbing_to_based": ("set", "Primes subcontracting to firms based in the state", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) "
        f"WHERE {org_where()} AND {home_where('sub')} AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        "MATCH (sub)-[:LOCATED_IN]->(home:Place) "
        f"WITH prime, sub, collect(DISTINCT home.state) AS detail, count(DISTINCT s) AS n, collect(p)[0] AS p "
        f"RETURN prime.name AS answer, sub.name AS partner, detail, n AS measure, {PATH} ORDER BY measure DESC, answer")),
    "sub_home_states": ("set", "Home states of this prime's subcontractors", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) WHERE {org_where()} AND prime.key IN $firm "
        f"AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        "MATCH (sub)-[:LOCATED_IN]->(home:Place) "
        f"WITH home.state AS st, count(DISTINCT sub) AS n, collect(DISTINCT sub.name)[0..3] AS detail, collect(p)[0] AS p "
        f"RETURN st AS answer, n AS measure, detail, {PATH} ORDER BY measure DESC")),
    "prime_and_buyer_for_sub": ("pair", "Prime and sub-agency this firm subcontracts for", lambda e: (
        f"MATCH {CHAIN}, (a)-[:AWARDED_TO]->(prime:Recipient) "
        f"WHERE sub.key IN $firm AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        f"WITH prime, sa, count(DISTINCT s) AS n, collect(p)[0] AS p "
        f"RETURN prime.name AS answer, sa.name AS partner, n AS measure, {PATH} ORDER BY measure DESC")),
    "sub_only_buyers": ("set", "Sub-agencies reached only as a subcontractor", lambda e: (
        f"MATCH {CHAIN} "
        f"WHERE sub.key IN $firm AND {naics_where()} AND {pop_where('s', 'sub_pop')} "
        "AND NOT EXISTS { (sa)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(b:Award {stub:false})-[:AWARDED_TO]->(r2:Recipient) "
        "WHERE r2.key IN $firm AND ($naics IS NULL OR EXISTS { (b)-[:CLASSIFIED_AS]->(nb:NAICS) WHERE nb.code IN $naics }) } "
        f"WITH sa, count(DISTINCT s) AS n, collect(p)[0] AS p RETURN sa.name AS answer, n AS measure, {PATH} "
        "ORDER BY measure DESC")),
    "based_subs_with_primes": ("set", "Local subcontractors that also win prime awards, and from whom", lambda e: (
        f"MATCH (sub:Recipient) WHERE {home_where('sub')} "
        f"AND EXISTS {{ (sub)<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award) WHERE {naics_where()} AND {pop_where('s', 'sub_pop')} }} "
        "MATCH p = (ag:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award {stub:false})-[:AWARDED_TO]->(sub) "
        f"WHERE {naics_where()} AND {pop_where('a', 'prime_pop')} "
        f"WITH sub, ag, count(DISTINCT a) AS n, collect(p)[0] AS p "
        f"RETURN sub.name AS answer, ag.name AS partner, n AS measure, {PATH} ORDER BY answer")),
    # --- the teaming network (derived TEAMED_WITH links: prime -> sub, one per working pair)
    "warm_intros": ("set", "Primes you could be introduced to, and who can introduce you", lambda e: WARM_INTROS),
    "intro_path": ("set", "Shortest chain of teaming partners from your firm to this one", lambda e: INTRO_PATH),
    "rivals": ("set", "Firms that sub to the same primes you do", lambda e: RIVALS),
    "corporate_family": ("set", "Business units in this firm's corporate family", lambda e: FAMILY),
    "umbrella_leads": ("set", "Other orders under the umbrella contracts this firm already subs on", lambda e: UMBRELLA_LEADS),
    # --- similarity plus connections
    "firms_like_mine": ("set", "Primes that already sub to firms like this one (lookalike -> prime)", lambda e: LOOKALIKE),
}


def route(q, e):
    """Pick a question shape from the wording and the entities found. Returns an INTENTS key or None."""
    low = q.lower()
    sub_word = re.search(r"subcontract|subaward|\bsubs?\b", low)
    if e["term"]:
        return "what_i_sell_primes" if (e["home"] or re.search(r"\bprimes?\b", low)) else "what_i_sell_buyers"
    if e["firm"]:
        if re.search(r"introduc|warm (path|intro)|connect (me|us)|get (me|us) (in )?to", low):
            return "intro_path" if len(e["firms"]) >= 2 else "warm_intros"
        if re.search(r"\brivals?\b|compet(e|es|ing|itors?|ition)", low):
            return "rivals"
        if re.search(r"umbrella|contract vehicles?|\bidiq\b|\bidvs?\b|\bbpas?\b|other orders|same (contract|vehicle)|(task|delivery) orders?", low):
            return "umbrella_leads"
        if re.search(r"corporate family|\bfamily\b|parent compan|sister compan|subsidiar", low):
            return "corporate_family"
        if re.search(r"\b(firms?|compan(y|ies)|businesses) (just |a lot )?like\b|similar to|look-?alikes?", low):
            return "firms_like_mine"
        if "only as a subcontractor" in low or "never as a direct prime" in low:
            return "sub_only_buyers"
        if "which states" in low and "based" in low:
            return "sub_home_states"
        if "as a subcontractor" in low and "which prime" in low:
            return "prime_and_buyer_for_sub"
        if re.search(r"(under|for|with) " + re.escape(e["firm"]["name"].split()[0].lower()), low) and sub_word:
            return "subs_of_prime_firm"
        if "under which prime" in low or ("is a subcontractor" in low):
            return "primes_for_sub_firm"
    if e["home"] and "also won" in low:
        return "based_subs_with_primes"
    if e["home"] and sub_word:
        return "primes_subbing_to_based"
    if "both as a prime" in low or ("as a prime" in low and "as a subcontractor" in low):
        return "prime_and_sub_firms"
    if " both " in low and len(e["pop"]) == 2:
        return "primes_in_both_states"
    if e["org"] and sub_word:
        if re.search(r"which (firms|companies) were subcontractors|which subcontractors", low):
            return "subs_on_buyer"
        if "prime" in low:
            return "primes_subbing"
    if "most subawards" in low:
        return "top_sub_by_count"
    if e["set_aside"]:
        return "set_aside_winners"
    if "departments" in low or "agencies" in low and "which" in low:
        return "buying_departments"
    if "sub-agency" in low and "most" in low:
        return "top_buyer_subagency"
    if "most dollars" in low:
        return "top_prime_by_dollars"
    if "most prime awards" in low or ("won the most" in low):
        return "top_prime_by_count"
    return None


FILLER = {"services", "service", "support", "work", "solutions", "products", "and", "or", "the", "a", "an", "of",
          "for", "it", "our", "we", "my", "like", "kind", "that", "this", "things", "stuff"}


def fulltext_query(term, mode="and"):
    """Relate's full-text query: plain words are ORed, `AND` and `word*` work, phrases do not. Drop filler words
    and require every remaining word (mode "and"), or accept any (mode "or")."""
    words = [w for w in re.findall(r"[a-z0-9]+", (term or "").lower()) if w not in FILLER] or \
        re.findall(r"[a-z0-9]+", (term or "").lower())
    return (" AND " if mode == "and" else " ").join(words) or None


def params(e, scope):
    eval_scope = scope == "eval"
    return {
        "naics": e["naics"] or (IT_NAICS if eval_scope else None),
        "prime_pop": e["pop"] or (FIVE if eval_scope else None),
        "sub_pop": e["pop"] or (FIVE if eval_scope else None),
        "home": e["home"] or None,
        "org_sub": e["org"]["code"] if e["org"] and e["org"]["label"] == "SubAgency" else None,
        "org_ag": e["org"]["code"] if e["org"] and e["org"]["label"] == "Agency" else None,
        "firm": e["firm"]["keys"] if e["firm"] else None,
        "set_aside": e["set_aside"] or None,
        "term": fulltext_query(e["term"]),
        "s1": e["pop"][0] if len(e["pop"]) > 1 else None,
        "s2": e["pop"][1] if len(e["pop"]) > 1 else None,
        "me": e["firms"][0]["keys"] if len(e["firms"]) >= 2 else None,
        "target": e["firms"][1]["keys"] if len(e["firms"]) >= 2 else None,
        "naics_dims": NAICS_DIMS, "agency_dims": AGENCY_DIMS, "k": 5,
    }


class Asker:
    def __init__(self, store=None):
        self.db = relate.connect(str(store or default_store()), read_only=True)
        self.vocab = Vocab(self.db)

    def ask(self, q, scope="all", llm=None, llm_mode="fallback"):
        """Answer q. Without `llm` the rule router picks the question shape. With `llm` (teaming/llm.py) the model
        picks the shape, or writes one read-only Cypher query; either way the answer comes from the graph.
        llm_mode "fallback" (default) asks the model only when no rule matches; "only" always asks it."""
        t0 = time.perf_counter()
        e = entities(q, self.vocab)
        intent = route(q, e)
        if llm is None or (llm_mode == "fallback" and intent is not None):
            return self.run(q, intent, e, scope, t0)
        from teaming.llm import apply_plan  # only imported when the optional LLM path is used
        return apply_plan(self, q, e, scope, llm, t0)

    def run(self, q, intent, e, scope, t0, via="rules"):
        out = {"question": q, "intent": intent, "entities": e, "rows": [], "answer": None, "via": via}
        if intent is None:
            out["error"] = "No question shape matched. Try `teaming ask --list` for the kinds of questions it answers."
            out["ms"] = (time.perf_counter() - t0) * 1000
            return out
        kind, title, build = INTENTS[intent]
        cypher = build(e)
        p = params(e, scope)
        rows = self.db.execute(cypher, p).data()
        if not rows and intent.startswith("what_i_sell") and " AND " in (p["term"] or ""):
            p["term"] = fulltext_query(e["term"], mode="or")  # no award matches every word: accept any word
            rows = self.db.execute(cypher, p).data()
        out.update(kind=kind, title=title, cypher=cypher, params=p, rows=rows)
        names = list(dict.fromkeys(r["answer"] for r in rows))
        if kind == "single":
            out["answer"] = names[0] if names else None
        elif kind == "pair":
            out["answer"] = [rows[0]["answer"], rows[0]["partner"]] if rows else None
        else:
            out["answer"] = names
        if rows and "partner" in rows[0]:  # pairs are always (prime, sub) or (firm, buyer)
            flip = intent == "subs_on_buyer"
            out["pairs"] = [[r["partner"], r["answer"]] if flip else [r["answer"], r["partner"]] for r in rows]
        out["ms"] = (time.perf_counter() - t0) * 1000
        return out


def render(out, explain=False, max_rows=10):
    lines = [f"Q: {out['question']}"]
    if out.get("error"):
        return "\n".join(lines + [out["error"]])
    if out.get("warning"):
        lines.append("WARNING: " + out["warning"])
    ans = out["answer"]
    if not out["rows"]:
        return "\n".join(lines + [f"A ({out['title']}): no matching records in the graph "
                                  f"({out['ms']:.0f} ms, shape: {out['intent']}). Try fewer or broader words, or another state."])
    if isinstance(ans, list) and out.get("kind") != "pair":
        shown = ", ".join(ans[:10]) + (f" (+{len(ans) - 10} more)" if len(ans) > 10 else "")
    else:
        shown = " / ".join(ans) if isinstance(ans, list) else str(ans)
    lines.append(f"A ({out['title']}): {shown}")
    for r in out["rows"][:max_rows]:
        extra = []
        if "partner" in r:
            extra.append(f"-> {r['partner']}")
        if r.get("measure") is not None:
            m = r["measure"]
            extra.append(f"[{m:,.0f}]" if isinstance(m, (int, float)) else f"[{m}]")
        if r.get("detail"):
            extra.append(f"{r['detail']}")
        lines.append(f"  - {r['answer']} {' '.join(extra)}")
        lines.append(f"      path: {' -> '.join(str(x) for x in r['path'])}")
    if len(out["rows"]) > max_rows:
        lines.append(f"  ... {len(out['rows']) - max_rows} more rows (--all to show)")
    lines.append(f"({len(out['rows'])} rows, {out['ms']:.0f} ms, shape: {out['intent']}"
                 + (f", chosen by {out['via']}" if out.get("via", "rules") != "rules" else "") + ")")
    if explain:
        shown = {k: v for k, v in out["entities"].items() if v}
        lines += ["entities: " + json.dumps(shown), "params: " + json.dumps(out["params"]), "cypher: " + out["cypher"]]
    return "\n".join(lines)
