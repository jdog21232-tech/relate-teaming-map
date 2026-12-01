# Day 1 notes, Session A (graph core), Dec 1 2026

## Result
- `store/teaming.rl` built: single-file Relate store, **5.3 MB**, all counts verified against the raw rows.
- `teaming/schema.md` written first (v1), then v1.1 added data notes. No names changed.
- Rebuild from scratch: `python teaming/fetch.py && python teaming/import.py --force` (fetch ~1 min, import <1 s).

## What worked
- **USAspending.gov needs no key and no account.** `POST /api/v2/download/awards/` (Custom Award Download)
  returns one zip with prime contracts and subawards, all 286 / 118 columns, in about 50 seconds.
  The download server caches identical requests (a second request with the same filters returned the same file).
- Relate 1.5.0 install: signed installer (ED25519 signature + SHA-256 checked), binary in `~/.local/bin/relate`.
  `relate skill install --agent claude-code` put the skill in `~/.claude/skills/relate`. `pip install relate-db`
  (1.5.0) works on the macOS system Python 3.9 in `.venv`.
- Import: Python builds de-duplicated node and edge sets, adds 10 uniqueness constraints, then writes everything
  in one transaction with `UNWIND $rows` batches of 500. Then it counts every label and every relationship type
  in the store and compares with what it built. All 10 labels and 13 (type, from, to) groups match.
- All 3 test queries ran with `--read-only --mode envelope`, exit 0, 3 to 11 ms each.

## What broke (and the fix)
1. The Relate skill's Python example uses `db.execute("BEGIN")` / `"COMMIT"`. In relate-db 1.5.0 that is a
   syntax error (`unexpected token "BEGIN"`). Fix: `conn.autocommit = False` then `conn.commit()` /
   `conn.rollback()` (the form in the skill's `references/client-python.md`). Possible `relate agent-feedback`
   report, but only with the owner's OK (not sent).
2. `spending_by_award_count` says 1,938 contracts for our filters; the download has 1,886 rows. The download is
   the source of truth for the graph; the 52-row gap is probably how the count endpoint counts child awards.
   Not checked further.
3. Relate collects anonymous usage metrics by default (`relate telemetry status` = enabled). Left as is; the
   owner can run `relate telemetry off`.

## Counts (from `teaming/import.py`)

| Node | Count | | Relationship | Count |
|---|---|---|---|---|
| Award | 1,952 (1,886 real + 66 stub) | | AWARDED_BY (Award→Office) | 1,952 |
| Recipient | 333 | | AWARDED_TO | 1,952 |
| Subaward | 314 | | CLASSIFIED_AS →NAICS / →PSC | 1,952 / 1,886 |
| Office | 303 | | HAS_SUBAWARD | 314 |
| Place | 226 (states + counties) | | SUBAWARDED_TO | 314 |
| PSC | 157 | | PERFORMED_IN Award / Subaward | 1,949 / 314 |
| SubAgency | 93 | | SET_ASIDE_FOR | 728 |
| Agency | 34 | | LOCATED_IN | 350 |
| SetAside | 11 | | PART_OF Office→Sub / Sub→Agency / county→state | 303 / 93 / 186 |
| NAICS | 3 | | | |

Raw-row check: 1,886 prime rows → 1,886 non-stub `Award`; 314 subaward rows → 314 `Subaward` each linked to an
`Award` and a `Recipient`.

Prime award spread: SD 605, NE 541, IA 393, MN 263, ND 84. NAICS 541519: 1,491, 541512: 236, 541511: 159.
Top buyers by award count: Air Force 319, NIH 249, Navy 199, VA 196, IHS 116, DISA 115.

## The 3 test queries (CLI, `--read-only --mode envelope`; timings trimmed)

### Q1. Which agencies buy 541512 (computer systems design) performed in South Dakota?
```cypher
MATCH (n:NAICS {code:'541512'})<-[:CLASSIFIED_AS]-(a:Award)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(st:Place {key:'SD'}),
      (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)
RETURN ag.name AS agency, count(a) AS awards, round(sum(a.obligated)) AS dollars ORDER BY dollars DESC LIMIT 5
```
```json
{"columns":["agency","awards","dollars"],"columnTypes":["STRING","INTEGER","FLOAT"],"rows":[
 {"agency":"Department of Defense","awards":6,"dollars":2724510.0},
 {"agency":"Department of Health and Human Services","awards":12,"dollars":1578908.0},
 {"agency":"Department of Energy","awards":1,"dollars":14433.0},
 {"agency":"Department of Veterans Affairs","awards":1,"dollars":4750.0}],"truncated":false,"notifications":[]}
```

### Q2. Woman-owned subcontractors working in SD, with the full agency → office → prime award → subaward → sub path
```cypher
MATCH p = (ag:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WHERE sub.woman_owned = true AND (s)-[:PERFORMED_IN]->(:Place {key:'SD'})
RETURN prime.name AS prime, a.piid AS prime_award, s.amount AS sub_amount, sub.name AS sub,
       [x IN nodes(p) | coalesce(x.name, x.piid, x.number)] AS path ORDER BY sub_amount DESC LIMIT 3
```
```json
{"columns":["prime","prime_award","sub_amount","sub","path"],"rows":[
 {"prime":"SCIENCE APPLICATIONS INTERNATIONAL CORPORATION","prime_award":"FA873022F0071","sub_amount":5965173.0,"sub":"STERLING COMPUTERS CORPORATION",
  "path":["Department of Defense","Department of the Air Force","FA8730  KESSEL RUN AFLCMC/HBBK","FA873022F0071","P010280868","STERLING COMPUTERS CORPORATION"]},
 {"prime":"SCIENCE APPLICATIONS INTERNATIONAL CORPORATION","prime_award":"47QFCA23F0017","sub_amount":5015335.0,"sub":"STERLING COMPUTERS CORPORATION",
  "path":["General Services Administration","Federal Acquisition Service","GSA FAS AAS FEDSIM","47QFCA23F0017","P010283213","STERLING COMPUTERS CORPORATION"]},
 {"prime":"SALIENT CRGT, INC.","prime_award":"47QFCA20F0043","sub_amount":2114433.0,"sub":"STERLING COMPUTERS CORPORATION",
  "path":["General Services Administration","Federal Acquisition Service","GSA FAS AAS FEDSIM","47QFCA20F0043","PO20231094","STERLING COMPUTERS CORPORATION"]}],"truncated":false,"notifications":[]}
```

### Q3. Which primes already subcontract to Minnesota-based firms? (teaming partners for a MN firm)
```cypher
MATCH (prime:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
      -[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'MN'})
RETURN prime.name AS prime, count(DISTINCT sub) AS mn_subs, collect(DISTINCT sub.name)[0..3] AS subs,
       round(sum(s.amount)) AS sub_dollars ORDER BY sub_dollars DESC LIMIT 5
```
```json
{"columns":["prime","mn_subs","subs","sub_dollars"],"rows":[
 {"prime":"GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC.","mn_subs":4,"subs":["MG FACILITY SERVICES, LLC","OPTUMINSIGHT, INC.","OPTUM360 LLC"],"sub_dollars":4387844.0},
 {"prime":"CACI, INC. - FEDERAL","mn_subs":1,"subs":["CARL ZEISS INDUSTRIAL QUALITY SOLUTIONS LLC"],"sub_dollars":287220.0},
 {"prime":"NORTHROP GRUMMAN SYSTEMS CORPORATION","mn_subs":1,"subs":["RACKMASTER SYSTEMS, INC"],"sub_dollars":140700.0},
 {"prime":"LEIDOS, INC.","mn_subs":1,"subs":["ARCAS TECHNOLOGY INCORPORATED"],"sub_dollars":77070.0}],"truncated":false,"notifications":[]}
```
All three read as sensible: Q2's path is a real chain (Air Force Kessel Run office → SAIC task order →
subaward → Sterling Computers, a woman-owned firm in North Sioux City, SD).

## Data-quality verdict: subawards are PRESENT but THIN and LOPSIDED
- 314 subcontracts, $99.8M, 54 distinct subcontractors, under 77 distinct prime awards.
- **Lopsided:** Sterling Computers is 158 of 314 rows (50%); Logistics365 28; Aviture 12. Peraton holds 116 of
  the prime side, SAIC 52, Northrop 36, GDIT 26.
- **Lagging:** FY2024 268 rows, FY2025 46, **FY2026 0**. Subaward reporting moved from FSRS to SAM.gov and recent
  years are thin. Do not promise FY2026 subawards.
- **Filtered on the sub's place:** the subaward file uses the subaward's place of performance. Only 11 of the 77
  primes are performed in our 5 states, so 66 primes are stubs (mostly VA/MD/FL/TX). This is fine for the story
  (national primes subcontracting into the Upper Midwest) and the chain is complete in the graph.
- By state of sub performance: SD 146, NE 143, MN 12, IA 11, ND 2. MN/IA/ND are very thin.
- Prime side is healthy: 1,886 awards, 265 prime recipients, 30+ agencies, 728 with a set-aside field (316 SBA).
- 9 firms appear as both prime and sub, which is the "same firm, two roles" link a flat table misses.

**Recommendation for Day 2 go/no-go: GO, but widen the subaward net.** Options, cheapest first:
(a) add more IT NAICS (518210 data processing/hosting, 541330 engineering, 541611 management consulting,
541690, 561210 facilities support) for both files; (b) also pull subawards whose *subawardee* is located in the
5 states (recipient_locations filter) regardless of where the work is done; (c) extend to FY2022–FY2023 for
subawards only. Store stays far under 100 MB either way (5.3 MB now). Session B should pick eval questions from
the prime side and from SD/NE subawards, where coverage is real.
