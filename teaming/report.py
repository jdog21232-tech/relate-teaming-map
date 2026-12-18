"""`teaming report`: a cited market-research brief from store/teaming.rl, for a contracting office or a small firm.

One plain-language question (or flags) -> editable filters -> seven report sections, each a read-only Cypher query
over the graph, every figure citing the award records behind it -> a Markdown report with sources, method and limits.

The question parser's word lists (VOCAB) and the section Cypher (SECTIONS, FIRM) are the single source of truth:
web/export_market.py ships both inside web/data/market.json, and the browser (web/research.js) runs the exact same
Cypher over the same records. tests/test_report.py checks the parser on tests/report_cases.json (the browser's
smoke test runs the same file) and that both engines return the same numbers.

No LLM, no network, no key. Optional: `--llm` lets a local model fill the filters only (teaming/llm.py); the graph
still answers.
"""
import json
import re
import time
from datetime import date

from teaming.ask import FIVE, default_store, norm_name

DATA_AS_OF = "2026-12-01"
COVERAGE = ("prime contract awards (award types A-D) with any action in FY2024-FY2026, performed in South Dakota, "
            "Minnesota, Iowa, Nebraska or North Dakota, NAICS 541511, 541512, 541519, 518210, 541330, 541611, 541690 "
            "and 561210, plus the subcontracts reported under them")

# ------------------------------------------------------------------ vocabulary (shared with the browser)
# Every pattern is written so Python `re` and JavaScript `RegExp` read it the same way (case-insensitive).
VOCAB = {
    "states": {"SD": "South Dakota", "MN": "Minnesota", "IA": "Iowa", "NE": "Nebraska", "ND": "North Dakota"},
    "other_states": ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware",
                     "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "kansas", "kentucky", "louisiana",
                     "maine", "maryland", "massachusetts", "michigan", "mississippi", "missouri", "montana", "nevada",
                     "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "ohio", "oklahoma",
                     "oregon", "pennsylvania", "rhode island", "south carolina", "tennessee", "texas", "utah",
                     "vermont", "virginia", "washington state", "west virginia", "wisconsin", "wyoming"],
    "naics": {"541511": "Custom computer programming", "541512": "Computer systems design",
              "541519": "Other computer related services", "518210": "Data processing, hosting",
              "541330": "Engineering services", "541611": "Management consulting",
              "541690": "Other scientific and technical consulting", "561210": "Facilities support services"},
    # topic words -> NAICS codes (first match wins per span; all matching topics are combined)
    "naics_topics": [
        # no NAICS code is cybersecurity-only: cyber words map to the general IT codes, with a note (topic_notes)
        [r"\bcyber ?security\b|\bcyber\b|\binformation assurance\b", ["541512", "541519"], "cyber: general IT codes"],
        [r"\bsoftware\b|\bprogramming\b|\bapp(lication)? development\b|\bdevsecops\b", ["541511"], "software"],
        [r"\bsystems? (design|integration|engineering)\b", ["541512"], "systems design"],
        [r"\bhelp ?desk\b|\bit support\b|\bnetwork (support|services)\b|\bcomputer related\b", ["541519"], "IT support"],
        [r"\bcloud\b|\bhosting\b|\bdata (processing|center)s?\b", ["518210"], "cloud and hosting"],
        [r"\bengineering\b", ["541330"], "engineering"],
        [r"\bmanagement consulting\b|\bprogram management\b|\bacquisition support\b|\bconsulting\b", ["541611"], "management consulting"],
        [r"\b(scientific|technical|environmental) consulting\b", ["541690"], "technical consulting"],
        [r"\bfacilit(y|ies)\b|\bbase operations\b|\bjanitorial\b|\bbuilding maintenance\b", ["561210"], "facilities support"],
        [r"\bIT\b|\b[Ii]nformation [Tt]echnology\b", ["541511", "541512", "541519"], "IT", True],
    ],
    # shown under the read-back whenever a topic maps to a code that is broader than the words asked
    "topic_notes": {
        "cyber: general IT codes": "No NAICS code is specific to cybersecurity. 541512 and 541519 cover all computer "
                                   "systems design and other computer services, including hardware resale and IT support, "
                                   "so most of these awards are general IT work. To narrow it, put description words in "
                                   "quotes, such as \"security\".",
        "IT support": "NAICS 541519 covers all other computer services (installation, repair, support), not only help desks.",
        "management consulting": "NAICS 541611 covers all administrative and general management consulting, "
                                 "not only program or acquisition support.",
    },
    "veteran_note": "Read as the service-disabled veteran-owned (SDVOSB) set-aside on the award. Veteran-owned firms "
                    "are marked in the Flags column of the firm tables.",
    "set_asides": {"SBA": "Small business set-aside (total)", "SBP": "Small business set-aside (partial)",
                   "8A": "8(a) competed", "8AN": "8(a) sole source", "HZC": "HUBZone set-aside",
                   "SDVOSBC": "SDVOSB set-aside", "SDVOSBS": "SDVOSB sole source", "WOSB": "Woman-owned small business",
                   "WOSBSS": "WOSB sole source", "ISBEE": "Indian small business economic enterprise",
                   "BI": "Buy Indian", "IEE": "Indian economic enterprise", "NONE": "No set-aside used"},
    "set_aside_words": [
        [r"\b8\(?a\)?\b", ["8A", "8AN"], "8(a)"],
        [r"\bhub ?zone\b", ["HZC"], "HUBZone"],
        [r"\bsdvosb\b|\bservice[- ]disabled\b|\bveteran[- ]owned\b|\bveterans? set[- ]asides?\b", ["SDVOSBC", "SDVOSBS"], "SDVOSB"],
        [r"\bwosb\b|\bwom[ae]n[- ]owned\b", ["WOSB", "WOSBSS"], "woman-owned"],
        [r"\bbuy indian\b|\bindian (small )?(business|economic)\b|\bisbee\b", ["ISBEE", "BI", "IEE"], "Indian enterprise"],
        [r"\bsmall[- ]business set[- ]asides?\b|\bset[- ]asides? for small business(es)?\b|\bsmall business (total|partial)\b",
         ["SBA", "SBP"], "small business set-aside"],
    ],
    # buyer aliases -> [label, code]; names in the data are matched too (with or without "Department of (the)")
    "agency_aliases": [
        [r"\bdod\b|\bdow\b|\bdepartment of war\b|\bdepartment of defense\b|\bdefense department\b|\bpentagon\b|\bmilitary\b", "Agency", "097"],
        [r"\barmy\b", "SubAgency", "2100"], [r"\bnavy\b|\bnaval\b", "SubAgency", "1700"],
        [r"\bair force\b|\busaf\b", "SubAgency", "5700"], [r"\bdisa\b", "SubAgency", "97AK"],
        [r"\bdcma\b", "SubAgency", "9763"], [r"\bdla\b", "SubAgency", "97AS"], [r"\bsocom\b", "SubAgency", "97ZS"],
        [r"\bva\b|\bveterans affairs\b", "Agency", "036"], [r"\bgsa\b", "Agency", "047"],
        [r"\bhhs\b", "Agency", "075"], [r"\bihs\b", "SubAgency", "7527"], [r"\bnih\b", "SubAgency", "7529"],
        [r"\bcdc\b", "SubAgency", "7523"], [r"\busda\b", "Agency", "012"], [r"\bdoi\b", "Agency", "014"],
        [r"\busgs\b", "SubAgency", "1434"], [r"\bbia\b", "SubAgency", "1450"], [r"\bdhs\b", "Agency", "070"],
        [r"\bdot\b", "Agency", "069"], [r"\bdoe\b", "Agency", "089"], [r"\bdoj\b", "Agency", "015"],
        [r"\bfbi\b", "SubAgency", "1549"], [r"\bnasa\b", "Agency", "080"], [r"\bfaa\b", "SubAgency", "6920"],
        [r"\bnoaa\b", "SubAgency", "1330"], [r"\bcoast guard\b", "SubAgency", "7008"], [r"\bfema\b", "SubAgency", "7022"],
    ],
    # what the question is mostly about (first match wins, in this order)
    "focus": [
        [r"introduc|warm (intro|path)|connect (me|us)|who (can|could) (get|connect)", "intros"],
        [r"subcontract|\bsubs?\b|subaward|teaming|team with|partners?\b|\bprimes? (that|who) (sub|hire)", "teaming"],
        [r"set[- ]asides?|sole source|socio[- ]?economic", "set_asides"],
        [r"small business(es)?|small firms?|sources? sought|capable (firms|vendors|sources)|\bsources\b", "small"],
        [r"who (wins|won|holds|has|performs)|incumbents?|winners?|top (vendors|contractors|primes|firms)|competitors?|competition|\bprimes?\b|vendors?", "winners"],
        [r"who (buys|bought|spends|purchases)|which (agencies|departments|offices|buyers)|buyers?|customers?|buying offices?", "buyers"],
        [r"market|landscape|overview|research|summar|brief|report", "overview"],
    ],
    # questions the public award record cannot answer: say so instead of guessing
    "out_of_scope": [
        [r"\bnext (year|fiscal year|fy)\b|\bforecast|\bpredict|\bwill (\w+ )?(spend|buy|award)|\bbudget|\bfuture\b|\bprojected?\b",
         "Teaming Map reports what was awarded (awards with an action in FY2024-FY2026). It does not forecast budgets or future spending."],
        [r"\bpassword|\bclassified\b|\bcui\b|\bproprietary\b|\bpricing data\b|\blabor rates?\b|\bbid prices?\b",
         "Teaming Map holds only public USAspending.gov award records: no prices, rates, proprietary or controlled data."],
    ],
    "filler": ["services", "service", "support", "work", "solutions", "the", "and", "or", "for", "of", "a", "an", "in"],
}

EMPTY = ("No prime awards in this data match all of these filters. Remove one (the buyer, the year or the set-aside "
         "first) or ask about a broader service.")

FOCUS_TITLES = {"overview": "Market overview", "buyers": "Who buys this", "winners": "Who holds this work today",
                "set_asides": "Set-aside history", "small": "Small-business sources", "teaming": "Teaming and subcontracting",
                "intros": "Warm introductions"}

# ------------------------------------------------------------------ the report Cypher (shared with the browser)
FILTER = """MATCH (a:Award) WHERE a.stub = false
  AND ($naics IS NULL OR EXISTS { (a)-[:CLASSIFIED_AS]->(nc:NAICS) WHERE nc.code IN $naics })
  AND ($states IS NULL OR EXISTS { (a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(st:Place) WHERE st.key IN $states })
  AND ($set_aside IS NULL OR EXISTS { (a)-[:SET_ASIDE_FOR]->(sx:SetAside) WHERE sx.code IN $set_aside })
  AND ($agency IS NULL OR EXISTS { (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) WHERE ag.code = $agency })
  AND ($subagency IS NULL OR EXISTS { (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sg:SubAgency) WHERE sg.code = $subagency })
  AND ($fy_from IS NULL OR a.fy >= $fy_from) AND ($fy_to IS NULL OR a.fy <= $fy_to)
  AND ($words IS NULL OR all(w IN $words WHERE toLower(coalesce(a.description, '')) CONTAINS w))
  AND ($firm IS NULL OR EXISTS { (a)-[:AWARDED_TO]->(fr:Recipient) WHERE fr.key IN $firm })"""

# Step 1 of every report: the matching prime awards. Each section then starts from that list (one index lookup per
# award) instead of re-checking the eight filters, which keeps a whole report well under a second in the browser.
MATCHED = FILTER + "\nRETURN a.key AS key ORDER BY key"
START = "MATCH (a:Award) WHERE a.key IN $awards"

FLAGS = ("[f IN [['8(a)', r.sba_8a], ['HUBZone', r.hubzone], ['SDVOSB', r.sdvosb], ['Woman-owned', r.woman_owned], "
         "['Veteran-owned', r.veteran_owned], ['Minority-owned', r.minority_owned]] WHERE f[1] = true | f[0]] AS flags")

SECTIONS = {
    "summary": START + """
OPTIONAL MATCH (a)-[:AWARDED_TO]->(r:Recipient)
OPTIONAL MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency)
OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(x:SetAside)
RETURN count(DISTINCT a) AS awards, sum(coalesce(a.obligated, 0.0)) AS dollars, count(DISTINCT sa) AS buyers,
       count(DISTINCT r) AS primes,
       sum(CASE WHEN r.small_business = true THEN coalesce(a.obligated, 0.0) ELSE 0.0 END) AS small_dollars,
       sum(CASE WHEN r.small_business = true THEN 1 ELSE 0 END) AS small_awards,
       sum(CASE WHEN x IS NOT NULL AND x.code <> 'NONE' THEN 1 ELSE 0 END) AS set_aside_awards,
       sum(CASE WHEN x IS NOT NULL THEN 1 ELSE 0 END) AS set_aside_reported,
       min(a.fy) AS fy_min, max(a.fy) AS fy_max""",
    "subtotals": START + """
MATCH (a)-[:HAS_SUBAWARD]->(s:Subaward)
RETURN count(DISTINCT s) AS subawards, sum(coalesce(s.amount, 0.0)) AS sub_dollars, count(DISTINCT a) AS awards_with_subs""",
    "buyers": START + """
MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency)-[:PART_OF]->(g:Agency)
OPTIONAL MATCH (a)-[:AWARDED_BY]->(o:Office)
WITH g, sa, a, o ORDER BY a.obligated DESC, a.key
WITH g, sa, count(DISTINCT a) AS awards, sum(coalesce(a.obligated, 0.0)) AS dollars,
     collect(DISTINCT o.name)[0..3] AS offices, collect(a.key)[0..3] AS cites
RETURN sa.name AS name, sa.code AS code, g.name AS parent, awards, dollars, offices, cites
ORDER BY dollars DESC, name LIMIT 15""",
    "winners": START + """
MATCH (a)-[:AWARDED_TO]->(r:Recipient)
WITH r, a ORDER BY a.obligated DESC, a.key
WITH r, count(a) AS awards, sum(coalesce(a.obligated, 0.0)) AS dollars, collect(a.key)[0..3] AS cites
RETURN r.name AS name, r.key AS key, r.city AS city, r.state AS state, r.small_business = true AS small, """ + FLAGS + """,
       awards, dollars, cites
ORDER BY dollars DESC, name LIMIT 15""",
    "set_asides": START + """
OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(x:SetAside)
WITH coalesce(x.code, '?') AS code, a ORDER BY a.obligated DESC, a.key
WITH code, count(a) AS awards, sum(coalesce(a.obligated, 0.0)) AS dollars, collect(a.key)[0..3] AS cites
RETURN code, awards, dollars, cites
ORDER BY dollars DESC, code""",
    "small": START + """
CALL {
  WITH a MATCH (a)-[:AWARDED_TO]->(r:Recipient) WHERE r.small_business = true
  RETURN r, 'prime' AS role, a.obligated AS amt
  UNION ALL
  WITH a MATCH (a)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(r:Recipient)
  WHERE r.small_business = true OR r.woman_owned = true OR r.veteran_owned = true OR r.sdvosb = true
     OR r.sba_8a = true OR r.hubzone = true OR r.minority_owned = true
  RETURN r, 'sub' AS role, s.amount AS amt
}
WITH r, a, role, amt ORDER BY a.obligated DESC, a.key
WITH r, collect(DISTINCT role) AS roles, count(*) AS records, sum(coalesce(amt, 0.0)) AS dollars,
     sum(CASE WHEN role = 'prime' THEN coalesce(amt, 0.0) ELSE 0.0 END) AS prime_dollars,
     sum(CASE WHEN role = 'sub' THEN coalesce(amt, 0.0) ELSE 0.0 END) AS sub_dollars, collect(DISTINCT a.key)[0..3] AS cites
RETURN r.name AS name, r.key AS key, r.city AS city, r.state AS state, roles, """ + FLAGS + """, records, prime_dollars, sub_dollars, dollars, cites
ORDER BY dollars DESC, name LIMIT 20""",
    "teaming": START + """
MATCH (a)-[:AWARDED_TO]->(p:Recipient)
MATCH (a)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WITH p, b, s, a ORDER BY s.amount DESC, s.key
WITH p, b, count(DISTINCT s) AS subawards, sum(coalesce(s.amount, 0.0)) AS dollars, collect(DISTINCT a.key)[0..3] AS cites
RETURN p.name AS prime, b.name AS sub, b.key AS sub_key, b.state AS sub_state, subawards, dollars, cites
ORDER BY dollars DESC, prime, sub LIMIT 20""",
    "awards": START + """
MATCH (a)-[:AWARDED_TO]->(r:Recipient)
OPTIONAL MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency)
OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(n:NAICS)
OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(x:SetAside)
RETURN a.key AS key, a.piid AS piid, a.fy AS fy, a.obligated AS dollars, a.last_action_date AS date,
       r.name AS recipient, sa.name AS buyer, n.code AS naics, x.code AS set_aside, a.description AS description
ORDER BY dollars DESC, key LIMIT 25""",
}

# A firm's profile (when the question names a firm and nothing else to filter on).
FIRM = {
    "prime": """MATCH (a:Award {stub:false})-[:AWARDED_TO]->(r:Recipient) WHERE r.key IN $firm
MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency)
WITH sa, a ORDER BY a.obligated DESC, a.key
WITH sa, count(a) AS awards, sum(coalesce(a.obligated, 0.0)) AS dollars, collect(a.key)[0..3] AS cites
RETURN sa.name AS name, awards, dollars, cites ORDER BY dollars DESC, name LIMIT 15""",
    "subs_for": """MATCH (p:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(r:Recipient)
WHERE r.key IN $firm
WITH p, s, a ORDER BY s.amount DESC, s.key
WITH p, count(DISTINCT s) AS subawards, sum(coalesce(s.amount, 0.0)) AS dollars, collect(DISTINCT a.key)[0..3] AS cites
RETURN p.name AS name, subawards, dollars, cites ORDER BY dollars DESC, name LIMIT 15""",
    "hires": """MATCH (r:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WHERE r.key IN $firm AND NOT b.key IN $firm
WITH b, s, a ORDER BY s.amount DESC, s.key
WITH b, count(DISTINCT s) AS subawards, sum(coalesce(s.amount, 0.0)) AS dollars, collect(DISTINCT a.key)[0..3] AS cites
RETURN b.name AS name, b.state AS state, subawards, dollars, cites ORDER BY dollars DESC, name LIMIT 15""",
    "intros": """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)<-[:TEAMED_WITH]-(mine:Recipient)-[:TEAMED_WITH]->(peer:Recipient)<-[:TEAMED_WITH]-(target:Recipient)
WHERE NOT peer.key IN $firm AND NOT target.key IN $firm AND target <> mine
  AND NOT EXISTS { (target)-[:TEAMED_WITH]->(m2:Recipient) WHERE m2.key IN $firm }
WITH target, count(DISTINCT peer) AS introducers, collect(DISTINCT peer.name)[0..2] AS via
RETURN target.name AS name, introducers, via ORDER BY introducers DESC, name LIMIT 10""",
    "rivals": """MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)<-[:TEAMED_WITH]-(prime:Recipient)-[:TEAMED_WITH]->(rival:Recipient)
WHERE NOT rival.key IN $firm
WITH rival, count(DISTINCT prime) AS shared, collect(DISTINCT prime.name)[0..2] AS primes
RETURN rival.name AS name, shared, primes ORDER BY shared DESC, name LIMIT 10""",
}

SOURCES = """MATCH (a:Award) WHERE a.key IN $keys
MATCH (a)-[:AWARDED_TO]->(r:Recipient)
OPTIONAL MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency)
OPTIONAL MATCH (a)-[:AWARDED_BY]->(o:Office)
OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(n:NAICS)
OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(x:SetAside)
OPTIONAL MATCH (a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(st:Place {level:'state'})
RETURN a.key AS key, a.piid AS piid, a.fy AS fy, a.obligated AS dollars, a.last_action_date AS date, a.url AS url,
       r.name AS recipient, sa.name AS buyer, o.name AS office, n.code AS naics, x.code AS set_aside, st.key AS state"""

# Plain-words method for each section: what the Cypher does, for the report's method appendix.
METHOD = {
    "matched": "Step 1: finds the prime awards that pass every filter (NAICS, place of performance, set-aside, buyer, fiscal year, description words, firm); each section below starts from that list.",
    "summary": "Counts the matching prime awards, their total obligated dollars over each award's life (USAspending total_obligated_amount, not one year's spending), distinct buying sub-agencies and distinct prime firms; small-business share uses the contracting officer's size determination on each prime award.",
    "subtotals": "Counts the subcontracts reported under the matching prime awards (FSRS / SAM.gov subaward reports).",
    "buyers": "Walks award -> contracting office -> sub-agency -> department and totals awards and lifetime obligated dollars per sub-agency. The buyer is the awarding sub-agency on the award's latest action (for example DCMA when it administers a Navy contract).",
    "winners": "Walks award -> prime firm and totals awards and dollars per firm, with socioeconomic flags from the award record.",
    "set_asides": "Groups the matching awards by the set-aside type reported on the award ('?' = not reported in this data).",
    "small": "Lists firms that did this work as a prime with a small-business size determination, or as a subcontractor with a small or socioeconomic flag. Prime dollars (the firm's own awards) and subcontract dollars (paid to it under another firm's prime award) are shown apart; Records counts both, and the Sources are the prime awards involved.",
    "teaming": "Walks prime firm <- award -> subaward -> subcontractor and totals subcontracts per prime -> sub pair.",
    "awards": "Lists the 25 largest matching prime awards by lifetime obligated dollars.",
    "prime": "This firm's prime awards, by buying sub-agency.",
    "subs_for": "Primes this firm subcontracts for (award -> subaward -> this firm).",
    "hires": "Subcontractors this firm hires on its own prime awards.",
    "intros": "Primes reachable through one teaming partner (derived TEAMED_WITH links: one per prime -> sub pair).",
    "rivals": "Firms that subcontract to the same primes as this firm.",
}


# ------------------------------------------------------------------ the question parser
def _rx(p):
    return re.compile(p, re.I)


def make_vocab(db):
    """Names read from the graph: buyers and firms. The browser builds the same lists from market.json."""
    orgs = []
    for label in ("Agency", "SubAgency"):
        for r in db.execute(f"MATCH (n:{label}) RETURN n.code AS code, n.name AS name ORDER BY code").data():
            orgs.append([label, r["code"], r["name"]])
    firms = {}
    for r in db.execute("MATCH (r:Recipient) RETURN r.key AS key, r.name AS name ORDER BY key").data():
        n = norm_name(r["name"] or "")
        if len(n.split()) >= 2 and len(n) >= 8:
            firms.setdefault(n, {"name": r["name"], "keys": []})["keys"].append(r["key"])
    return {"orgs": orgs, "firms": firms}


def org_aliases(name):
    low = (name or "").lower()
    out = {low}
    short = re.sub(r"^(u\.s\. )?department of (the )?", "", low)
    if short != low and len(short.split()) >= 2:
        out.add(short)
    return out


def parse(q, names):
    """Read a question into filters. Returns a dict the CLI and the page render the same way:
    {filters, focus, mode, read (chips: what was understood, from which words), notes, error}."""
    asked = q
    low = " " + q.lower() + " "
    out = {"question": q, "filters": {}, "focus": "overview", "mode": "market", "read": [], "notes": [], "error": None}
    f = out["filters"]
    for rx, msg in VOCAB["out_of_scope"]:
        if _rx(rx).search(low):
            out["error"] = {"kind": "out_of_scope", "message": msg}
            return out
    # firm first: the longest firm name found in the normalized question. Its words are then blanked out, so a firm
    # called "... Consulting" or "... Information Technology" does not also read as a service or a buyer.
    nq = " " + norm_name(q) + " "
    hits = [n for n in names["firms"] if " " + n + " " in nq]
    firm = None
    if hits:
        n = max(hits, key=len)
        firm = names["firms"][n]
        f["firm"] = firm["keys"]
        out["firm_name"] = firm["name"]
        for w in n.lower().split():
            low = re.sub(r"\b" + re.escape(w) + r"\b", " ", low)
            q = re.sub(r"\b" + re.escape(w) + r"\b", " ", q, flags=re.I)
    # states: names, or the 2-letter codes in capitals
    states = []
    for code, name in VOCAB["states"].items():
        if _rx(r"\b" + name.lower() + r"\b").search(low) or re.search(r"\b" + code + r"\b", q):
            states.append(code)
    if "upper midwest" in low or "five states" in low or "5 states" in low:
        states = states or list(FIVE)
    others = [s for s in VOCAB["other_states"] if _rx(r"\b" + s + r"\b").search(low)]
    if states:
        f["states"] = states
        out["read"].append({"kind": "states", "label": "Performed in " + ", ".join(states)})
    if others:
        msg = ("Coverage today is SD, MN, IA, NE and ND (place of performance). "
               + ", ".join(o.title() for o in others) + " is outside it; nationwide data is on the roadmap.")
        if not states:
            out["error"] = {"kind": "coverage", "message": msg}
            return out
        out["notes"].append(msg)
    # NAICS: explicit codes, else topic words
    codes = [c for c in re.findall(r"\b\d{6}\b", q) if c in VOCAB["naics"]]
    unknown = [c for c in re.findall(r"\b\d{6}\b", q) if c not in VOCAB["naics"]]
    topic, labels = None, []
    if not codes:
        for rx, cs, label, *cs_flag in VOCAB["naics_topics"]:
            # a case-sensitive pattern ("IT", not the word "it") is tested on the question as typed
            if (re.search(rx, q) if cs_flag else _rx(rx).search(low)):
                if label == "IT" and topic:
                    continue  # "IT" only when nothing more specific was named
                codes += [c for c in cs if c not in codes]
                topic = topic + ", " + label if topic else label
                labels.append(label)
    if unknown:
        msg = "NAICS " + ", ".join(unknown) + " is not in this data; it covers " + ", ".join(VOCAB["naics"]) + "."
        if not codes:
            out["error"] = {"kind": "coverage", "message": msg}
            return out
        out["notes"].append(msg)
    if codes:
        f["naics"] = codes
        out["read"].append({"kind": "naics", "label": "NAICS " + ", ".join(codes) + (f" (from '{topic}')" if topic else "")})
        out["notes"] += [VOCAB["topic_notes"][x] for x in labels if x in VOCAB["topic_notes"]]
    # set-asides
    sa, sa_label = [], []
    for rx, cs, label in VOCAB["set_aside_words"]:
        if _rx(rx).search(low):
            sa += [c for c in cs if c not in sa]
            sa_label.append(label)
    if sa:
        f["set_aside"] = sa
        out["read"].append({"kind": "set_aside", "label": "Set-aside: " + ", ".join(sa_label)})
        if "SDVOSB" in sa_label and re.search(r"\bveteran", low):
            out["notes"].append(VOCAB["veteran_note"])
    # buyer: the longest alias or name that appears as whole words
    best = None
    for rx, label, code in VOCAB["agency_aliases"]:
        m = _rx(rx).search(low)
        if m and (best is None or len(m.group(0)) > best[0]):
            best = (len(m.group(0)), label, code)
    for label, code, name in names["orgs"]:
        for alias in org_aliases(name):
            if len(alias) >= 4 and re.search(r"\b" + re.escape(alias) + r"\b", low):
                if best is None or len(alias) > best[0] or (len(alias) == best[0] and label == "SubAgency"):
                    best = (len(alias), label, code)
    if best:
        name = next((n for l, c, n in names["orgs"] if l == best[1] and c == best[2]), best[2])
        f["agency" if best[1] == "Agency" else "subagency"] = best[2]
        out["read"].append({"kind": "agency", "label": "Buyer: " + name})
    # fiscal years
    yrs = sorted({2000 + int(y) for y in re.findall(r"\bfy ?(?:20)?(2[0-9])\b", low)} |
                 {int(y) for y in re.findall(r"\b(20[12][0-9])\b", low)})
    if yrs:
        inside = [y for y in yrs if 2024 <= y <= 2026]
        if not inside:
            out["error"] = {"kind": "coverage", "message": "This data covers FY2024 to FY2026 only."}
            return out
        if len(inside) < len(yrs):
            out["notes"].append("Only FY2024 to FY2026 is in this data; other years were left out.")
        if re.search(r"\bsince\b|\bafter\b|\bfrom (fy ?)?20|\bonward", low) and len(inside) == 1:
            f["fy_from"] = inside[0]
        else:
            f["fy_from"], f["fy_to"] = inside[0], inside[-1]
        if not f.get("fy_to"):
            fy = f"Latest action in FY{f['fy_from']} or later"
        elif f["fy_to"] == f["fy_from"]:
            fy = f"Latest action in FY{f['fy_from']}"
        else:
            fy = f"Latest action in FY{f['fy_from']}-FY{f['fy_to']}"
        out["read"].append({"kind": "fy", "label": fy})
    # keywords: a quoted phrase
    m = re.search(r'"([^"]{3,})"', asked)
    if m:
        words = [w for w in re.findall(r"[a-z0-9]+", m.group(1).lower()) if len(w) >= 3 and w not in VOCAB["filler"]]
        if words:
            f["words"] = words
            out["read"].append({"kind": "words", "label": "Description contains: " + " + ".join(words)})
    if firm:
        out["read"].append({"kind": "firm", "label": "Firm: " + firm["name"]})
    for rx, focus in VOCAB["focus"]:
        if _rx(rx).search(low):
            out["focus"] = focus
            break
    market_filters = [k for k in f if k != "firm"]
    if f.get("firm") and (not market_filters or out["focus"] in ("intros", "teaming")):
        out["mode"] = "firm"
    if not f and out["focus"] == "overview" and not re.search(r"market|overview|landscape|summar", low):
        out["error"] = {"kind": "unread", "message": "No filter or topic found in that question. Try a sample question, "
                        "or name a service (e.g. cybersecurity, engineering), a state, a buyer or a set-aside."}
    if not f and not out["error"]:
        out["notes"].append("No filter found, so the report covers every award in the data.")
    return out


def params(filters):
    f = filters
    return {"naics": f.get("naics"), "states": f.get("states"), "set_aside": f.get("set_aside"),
            "agency": f.get("agency"), "subagency": f.get("subagency"), "fy_from": f.get("fy_from"),
            "fy_to": f.get("fy_to"), "words": f.get("words"), "firm": f.get("firm")}


# ------------------------------------------------------------------ running the report
class Reporter:
    def __init__(self, store=None, db=None):
        if db is None:
            import relate
            db = relate.connect(str(store or default_store()), read_only=True)
        self.db = db
        self.names = make_vocab(db)

    def q(self, cypher, p):
        return self.db.execute(cypher, p).data()

    def report(self, question=None, filters=None, focus=None):
        t0 = time.perf_counter()
        if question:
            parsed = parse(question, self.names)
        else:
            parsed = {"question": None, "filters": {}, "focus": "overview", "mode": "market", "read": [], "notes": [], "error": None}
        if filters:
            parsed["filters"].update({k: v for k, v in filters.items() if v})
            if not (parsed["error"] and parsed["error"]["kind"] == "out_of_scope"):
                parsed["error"] = None if parsed["filters"] else parsed["error"]
        if focus:
            parsed["focus"] = focus
        out = dict(parsed, sections={}, sources=[], data_as_of=DATA_AS_OF, coverage=COVERAGE)
        if parsed["error"]:
            out["ms"] = (time.perf_counter() - t0) * 1000
            return out
        p = params(parsed["filters"])
        if parsed["mode"] != "firm":
            p["awards"] = [r["key"] for r in self.q(MATCHED, p)]
        names = FIRM if parsed["mode"] == "firm" else SECTIONS
        for name, cypher in names.items():
            out["sections"][name] = self.q(cypher, p)
        keys = []
        for rows in out["sections"].values():
            for r in rows:
                for k in r.get("cites") or []:
                    if k not in keys:
                        keys.append(k)
        if "awards" in out["sections"]:
            for r in out["sections"]["awards"]:
                if r["key"] not in keys:
                    keys.append(r["key"])
        by_key = {r["key"]: r for r in self.q(SOURCES, {"keys": keys})} if keys else {}
        out["sources"] = [by_key[k] for k in keys if k in by_key]
        out["ms"] = (time.perf_counter() - t0) * 1000
        return out


# ------------------------------------------------------------------ Markdown
def fixed(x, d):
    """Round like JavaScript's toFixed (exact binary value, ties up), so the page and the CLI print the same figures."""
    from decimal import ROUND_HALF_UP, Decimal
    return str(Decimal(x).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP))


def money(n):
    n = n or 0
    if abs(n) >= 1e9:
        return f"${fixed(n / 1e9, 1)}B"
    if abs(n) >= 1e6:
        return f"${fixed(n / 1e6, 1)}M"
    if abs(n) >= 1e3:
        return f"${fixed(n / 1e3, 0)}K"
    return f"${int(fixed(n, 0)):,}"


def plural(n, one, many):
    return f"{n or 0} {one if n == 1 else many}"


def pct(a, b):
    return f"{fixed(100 * a / b, 0)}%" if b else "n/a"


def _cell(s):
    return str(s if s is not None else "").replace("|", "/").replace("\n", " ")


def to_markdown(r, today=None):
    """An acquisition-friendly market-research brief. Plain Markdown: pastes into a Word or Google document."""
    today = today or date.today().isoformat()
    num = {s["key"]: i + 1 for i, s in enumerate(r["sources"])}
    cite = lambda keys: " ".join(f"[{num[k]}]" for k in (keys or []) if k in num)  # noqa: E731
    L = [f"# Market research brief: {r['question'] or 'custom filters'}", "",
         f"Prepared {today} with Teaming Map (JustGreen Technology). Draft for the contracting officer's review; "
         f"each table row cites up to three of its largest award records (listed under Sources); totals and counts "
         f"come from the queries described under Method.", ""]
    L += ["## 1. Question and scope", ""]
    if r["question"]:
        L.append(f"- Question: \"{r['question']}\"")
    L.append("- Read as: " + ("; ".join(c["label"] for c in r["read"]) or "no filters (all records)"))
    for n in r["notes"]:
        L.append(f"- Note: {n}")
    L.append(f"- Data: USAspending.gov, pulled {r['data_as_of']}: {r['coverage']}.")
    L.append("")
    if r.get("error"):
        L += ["## Result", "", r["error"]["message"], ""]
        return "\n".join(L)
    S = r["sections"]
    if r["mode"] == "firm":
        L += [f"## 2. Firm profile: {r.get('firm_name')}", ""]
        blocks = [("prime", "Prime awards by buyer", ["Buyer", "Awards", "Lifetime obligated", "Sources"],
                   lambda x: [x["name"], x["awards"], money(x["dollars"]), cite(x["cites"])]),
                  ("subs_for", "Primes this firm subcontracts for", ["Prime", "Subawards", "Amount", "Sources"],
                   lambda x: [x["name"], x["subawards"], money(x["dollars"]), cite(x["cites"])]),
                  ("hires", "Subcontractors this firm hires", ["Subcontractor", "State", "Subawards", "Amount", "Sources"],
                   lambda x: [x["name"], x["state"], x["subawards"], money(x["dollars"]), cite(x["cites"])]),
                  ("intros", "Warm introductions (primes one partner away)", ["Prime", "Introducers", "Ask"],
                   lambda x: [x["name"], x["introducers"], ", ".join(x["via"])]),
                  ("rivals", "Firms that sub to the same primes", ["Firm", "Shared primes", "Primes"],
                   lambda x: [x["name"], x["shared"], ", ".join(x["primes"])])]
        n = 3
    else:
        s = (S["summary"] or [{}])[0]
        t = (S["subtotals"] or [{}])[0]
        L += ["## 2. Summary", ""]
        if not s.get("awards"):
            L += [f"- {EMPTY}", ""]
            return "\n".join(L)
        L.append(f"- {s.get('awards', 0):,} prime awards with their latest action in FY{s.get('fy_min')}" + (f"-FY{s.get('fy_max')}" if s.get('fy_max') != s.get('fy_min') else "") + "; "
                 f"{money(s.get('dollars'))} total obligated over the life of these awards; {plural(s.get('buyers', 0), 'buying sub-agency', 'buying sub-agencies')}; "
                 f"{plural(s.get('primes', 0), 'prime firm', 'prime firms')}.")
        L.append(f"- Small-business primes: {s.get('small_awards', 0):,} awards, {money(s.get('small_dollars'))} "
                 f"({pct(s.get('small_dollars', 0), s.get('dollars', 0))} of dollars).")
        L.append(f"- Set-aside reported on {s.get('set_aside_reported', 0):,} awards; {s.get('set_aside_awards', 0):,} of them used one.")
        L.append(f"- Subcontracting: {t.get('subawards', 0):,} subcontracts worth {money(t.get('sub_dollars'))} "
                 f"reported under {t.get('awards_with_subs', 0):,} of these awards.")
        L.append("")
        sa = VOCAB["set_asides"]
        blocks = [("buyers", "Who buys this (buying sub-agencies)", ["Buyer", "Department", "Awards", "Lifetime obligated", "Top offices", "Sources"],
                   lambda x: [x["name"], x["parent"], x["awards"], money(x["dollars"]), "; ".join(x["offices"]), cite(x["cites"])]),
                  ("winners", "Who holds this work today (prime firms)", ["Firm", "Based", "Small?", "Flags", "Awards", "Lifetime obligated", "Sources"],
                   lambda x: [x["name"], f"{x['city'] or ''} {x['state'] or ''}".strip(), "yes" if x["small"] else "",
                              ", ".join(x["flags"]), x["awards"], money(x["dollars"]), cite(x["cites"])]),
                  ("set_asides", "Set-aside history", ["Set-aside", "Awards", "Lifetime obligated", "Sources"],
                   lambda x: [sa.get(x["code"], "Not reported in this data" if x["code"] == "?" else x["code"]), x["awards"], money(x["dollars"]), cite(x["cites"])]),
                  ("small", "Small-business sources already doing this work", ["Firm", "Based", "Role", "Flags", "Records", "As prime", "As sub", "Sources"],
                   lambda x: [x["name"], f"{x['city'] or ''} {x['state'] or ''}".strip(), " + ".join(x["roles"]), ", ".join(x["flags"]),
                              x["records"], money(x["prime_dollars"]), money(x["sub_dollars"]), cite(x["cites"])]),
                  ("teaming", "Teaming: primes that subcontract this work", ["Prime", "Subcontractor", "Sub based", "Subawards", "Amount", "Sources"],
                   lambda x: [x["prime"], x["sub"], x["sub_state"], x["subawards"], money(x["dollars"]), cite(x["cites"])])]
        n = 3
    for key, title, head, row in blocks:
        rows = S.get(key) or []
        L += [f"## {n}. {title}", ""]
        n += 1
        if not rows:
            L += ["No matching records in this data.", ""]
            continue
        L.append("| " + " | ".join(head) + " |")
        L.append("|" + "---|" * len(head))
        for x in rows:
            L.append("| " + " | ".join(_cell(v) for v in row(x)) + " |")
        L.append("")
    L += [f"## {n}. Sources", "", "Every award record cited above, with its public USAspending.gov page.", ""]
    for i, s in enumerate(r["sources"], 1):
        L.append(f"{i}. {s['piid']} ({s['buyer'] or 'buyer unknown'}; {s['office'] or ''}) to {s['recipient']}, "
                 f"{money(s['dollars'])} total obligated (award lifetime), latest action FY{s['fy']}, NAICS {s['naics']}, set-aside {s['set_aside'] or 'not reported'}, "
                 f"performed in {s['state'] or '?'}. {s['url']}")
    L += ["", f"## {n + 1}. Method and limits", ""]
    for k in (["matched"] if r["mode"] != "firm" else []) + list(r["sections"]):
        L.append(f"- {k}: {METHOD.get(k, '')}")
    L += ["- Each section is one read-only Cypher query over a Relate graph of the records; the same queries run in "
          "the browser and the command line (`teaming report --format json` prints them with the results).",
          "- Dollars are each award's total obligated amount since it began (USAspending total_obligated_amount), so "
          "awards that started before FY2024 bring their earlier years with them; the fiscal year is the year of the "
          "award's latest action, and a fiscal-year filter selects awards by that latest action.",
          "- Limits: subaward reporting by primes is incomplete and lags; size and socioeconomic flags are as reported "
          "on the award, not a current SAM.gov certification; coverage is the five states, FY2024-FY2026 and the eight "
          "NAICS codes above. Confirm any firm's current status in SAM.gov before relying on it.", ""]
    return "\n".join(L)


def main(argv=None):
    import argparse
    ap = argparse.ArgumentParser(prog="teaming report", description="Cited market-research brief from the graph.")
    ap.add_argument("question", nargs="?", help='e.g. "Who buys engineering services in Minnesota?"')
    ap.add_argument("--naics", nargs="*"), ap.add_argument("--state", nargs="*"), ap.add_argument("--set-aside", nargs="*")
    ap.add_argument("--agency"), ap.add_argument("--subagency"), ap.add_argument("--fy-from", type=int), ap.add_argument("--fy-to", type=int)
    ap.add_argument("--words", nargs="*"), ap.add_argument("--focus", choices=list(FOCUS_TITLES))
    ap.add_argument("--format", choices=["md", "json"], default="md"), ap.add_argument("--out")
    ap.add_argument("--llm", action="store_true", help="let a local model (Ollama) fill the filters when the rules read nothing")
    a = ap.parse_args(argv)
    if not a.question and not any([a.naics, a.state, a.set_aside, a.agency, a.subagency, a.fy_from, a.words]):
        ap.error("give a question or at least one filter")
    rep = Reporter()
    flt = {"naics": a.naics, "states": [s.upper() for s in a.state] if a.state else None, "set_aside": a.set_aside,
           "agency": a.agency, "subagency": a.subagency, "fy_from": a.fy_from, "fy_to": a.fy_to,
           "words": [w.lower() for w in a.words] if a.words else None}
    r = rep.report(a.question, flt, a.focus)
    if a.llm and r.get("error") and r["error"]["kind"] == "unread":
        from teaming.llm import fill_filters
        got = fill_filters(a.question, rep.names)
        if got:
            got.update({k: v for k, v in flt.items() if v})  # flags given on the command line win
            r = rep.report(None, got, a.focus)
            r["question"] = a.question
            r["notes"].append("Filters filled by the local model; the graph answered.")
    if a.format == "json":
        r["cypher"] = {k: (FIRM if r["mode"] == "firm" else SECTIONS)[k] for k in r["sections"]}
        if r["mode"] != "firm":
            r["cypher"] = {"matched": MATCHED, **r["cypher"]}
        text = json.dumps(r, indent=2, default=str)
    else:
        text = to_markdown(r)
    if a.out:
        open(a.out, "w").write(text)
        print(f"wrote {a.out} ({len(r['sources'])} sources, {r['ms']:.0f} ms)")
    else:
        print(text)


if __name__ == "__main__":
    main()
