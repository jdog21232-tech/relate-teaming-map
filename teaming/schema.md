# Teaming Map graph schema (v1.3, Dec 1 2026)

Owner of this file: Session A (graph core). Sessions B (`eval/`) and C (`docs/`, `web/`, `README.md`) read it.
If a name changes, the change is logged at the bottom under "Changelog" so other sessions can follow.

## Scope of the data

- Source: USAspending.gov public API, Custom Award Download (`POST /api/v2/download/awards/`), no key, no account.
- Prime awards: contracts only (award types A, B, C, D = BPA call, purchase order, delivery order, definitive contract).
- Subawards: procurement subcontracts (FSRS / SAM.gov reports) under those primes.
- Time: any action dated FY2024 to FY2026 (Oct 1 2023 to Sep 30 2026).
- Prime NAICS: 541511 (custom programming), 541512 (computer systems design), 541519 (other computer related),
  plus since Day 2: 518210 (data processing, hosting), 541330 (engineering), 541611 (management consulting),
  541690 (other technical consulting), 561210 (facilities support).
- Two pulls (`teaming/fetch.py`, `PULLS`):
  - `core`: prime awards **and** subawards with place of performance in SD, MN, IA, NE, ND.
  - `sub_home`: subawards to firms **based** in those 5 states, wherever the work was done. Many newer
    (SAM.gov era) subaward reports have no place of performance at all, so only this pull finds them.
- Store: one file, `store/teaming.rl` (Relate single-file mode). Rebuild: `python teaming/fetch.py && python teaming/import.py --force`.

## Picture

```
(Agency)<-[:PART_OF]-(SubAgency)<-[:PART_OF]-(Office)<-[:AWARDED_BY]-(Award)-[:AWARDED_TO]->(Recipient)
                                                                     |  |  |                     |
                                                   [:CLASSIFIED_AS]--+  |  +--[:SET_ASIDE_FOR]->(SetAside)
                                                  (NAICS) (PSC)         |                        [:LOCATED_IN]
                                                          [:PERFORMED_IN]->(Place:county)-[:PART_OF]->(Place:state)
(Award)-[:HAS_SUBAWARD]->(Subaward)-[:SUBAWARDED_TO]->(Recipient)
(Subaward)-[:PERFORMED_IN]->(Place)
```

A firm is ONE `Recipient` node whether it is a prime, a sub, or both. So "prime → sub" chains are
`(prime:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)`.

## Nodes

All property names are snake_case. Money is a float in US dollars. Dates are ISO strings `YYYY-MM-DD`.
Fiscal year `fy` is an integer (FY2025 = Oct 1 2024 to Sep 30 2025). Missing values are absent (null), never "".

| Label | Key property (unique) | Other properties |
|---|---|---|
| `Agency` | `code` (toptier code, e.g. `"097"` DoD) | `name` |
| `SubAgency` | `code` (e.g. `"2100"` Army) | `name` |
| `Office` | `code` (awarding office code, e.g. `"W6QM8Z"`) | `name` |
| `Award` | `key` (USAspending `contract_award_unique_key`, e.g. `CONT_AWD_W912MM24F0014_9700_NNG15SC65B_8000`) | `piid`, `parent_piid`, `description`, `obligated` (total dollars obligated), `current_value`, `potential_value`, `start_date`, `end_date`, `last_action_date`, `fy` (FY of `last_action_date`), `award_type`, `url` (usaspending.gov permalink), `stub` (true only if the award came from a subaward row and is not in the prime file) |
| `Recipient` | `key` = UEI if present, else `"NAME:" + upper-cased name` | `uei`, `name`, `parent_uei`, `parent_name`, `city`, `state`, `small_business` (true/false/null, from the contracting officer's size determination on a prime award), `woman_owned`, `veteran_owned`, `sdvosb`, `minority_owned`, `sba_8a`, `hubzone` (booleans; from prime award flags or subawardee business types) |
| `Subaward` | `key` (subaward report id + number, stable) | `number`, `amount`, `action_date`, `fy`, `description` |
| `NAICS` | `code` (string, e.g. `"541512"`) | `description` |
| `PSC` | `code` (e.g. `"D399"`) | `description` |
| `Place` | `key`: `"SD"` for a state, `"SD:MINNEHAHA"` for a county | `level` (`"state"` or `"county"`), `state` (2-letter), `county` (upper case, county level only), `name` |
| `SetAside` | `code` (e.g. `"SBA"`, `"8AN"`, `"WOSB"`, `"NONE"`) | `name` (e.g. "Small Business Set Aside - Total") |
| `Family` (derived) | `key` = the shared `parent_uei` | `uei`, `name` (parent name as filed), `members` (firms in the graph, 2 or more) |
| `Vehicle` (derived) | `key` = USAspending's IDV id (`CONT_IDV_<piid>_<agency>`) | `piid` (the umbrella contract number: IDIQ, BPA, GWAC), `orders` (orders in the graph, 2 or more), `url` (its USAspending page) |

## Relationships

| Type | From → To | Properties | Meaning |
|---|---|---|---|
| `AWARDED_BY` | `Award` → `Office` (→ `SubAgency` if the office is unknown) | | Which contracting office made the award |
| `PART_OF` | `Office` → `SubAgency`, `SubAgency` → `Agency`, `Place:county` → `Place:state` | | Hierarchy |
| `AWARDED_TO` | `Award` → `Recipient` | | The prime contractor |
| `HAS_SUBAWARD` | `Award` → `Subaward` | | Subcontract reported under this prime award |
| `SUBAWARDED_TO` | `Subaward` → `Recipient` | | The subcontractor |
| `CLASSIFIED_AS` | `Award` → `NAICS`, `Award` → `PSC` | | Industry code and product/service code of the prime award |
| `PERFORMED_IN` | `Award` → `Place`, `Subaward` → `Place` | | Place of performance (county when known, else state) |
| `SET_ASIDE_FOR` | `Award` → `SetAside` | | Set-aside type used for the prime award (`NONE` = no set-aside) |
| `LOCATED_IN` | `Recipient` → `Place` | | Where the firm is based (state, county when known) |
| `TEAMED_WITH` (derived) | `Recipient` → `Recipient` | `subawards`, `awards`, `dollars` | Prime firm subcontracted to sub firm at least once: one link per pair, summarizing the chain `prime<-AWARDED_TO-award-HAS_SUBAWARD->subaward-SUBAWARDED_TO->sub` |
| `IN_FAMILY` (derived) | `Recipient` → `Family` | | The firm reports this parent company |
| `UNDER` (derived) | `Award` → `Vehicle` | | The order was placed under this umbrella contract (only umbrellas with 2+ orders in the graph) |

Path tip: to reach the state from an award, use `(a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(st:Place {level:'state'})`.
To reach the top agency, use `(a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)`.

## Five example questions as Cypher

1. Which agencies buy computer systems design (541512) in South Dakota, and how much?
```cypher
MATCH (n:NAICS {code:'541512'})<-[:CLASSIFIED_AS]-(a:Award)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(st:Place {key:'SD'}),
      (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)
RETURN ag.name AS agency, count(a) AS awards, sum(a.obligated) AS dollars
ORDER BY dollars DESC
```

2. Who wins small-business set-aside IT awards in North Dakota?
```cypher
MATCH (sa:SetAside)<-[:SET_ASIDE_FOR]-(a:Award)-[:AWARDED_TO]->(r:Recipient),
      (a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'ND'})
WHERE sa.code <> 'NONE'
RETURN r.name AS winner, sa.name AS set_aside, count(a) AS awards, sum(a.obligated) AS dollars
ORDER BY dollars DESC LIMIT 10
```

3. Which primes with Army awards subcontract to small or woman-owned firms? (prime → sub chain, the path is the proof)
```cypher
MATCH p = (:SubAgency {name:'Department of the Army'})<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)
          -[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WHERE sub.woman_owned = true OR sub.small_business = true
RETURN prime.name, a.piid, s.amount, sub.name, p LIMIT 25
```

4. Which primes already subcontract to firms based in Minnesota? (teaming partners for a MN firm)
```cypher
MATCH (prime:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
      -[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'MN'})
RETURN prime.name AS prime, count(DISTINCT sub) AS mn_subs, sum(s.amount) AS sub_dollars
ORDER BY sub_dollars DESC LIMIT 10
```

5. For one firm (by UEI), show every agency it has worked for, as prime or as sub.
   (Two separate OPTIONAL MATCHes multiply: for Sterling, 407 prime paths x 158 sub paths hit Relate's
   256 MB value limit. A `CALL { ... UNION ... }` keeps the two roles apart.)
```cypher
MATCH (r:Recipient {uei:$uei})
CALL {
  WITH r MATCH (r)<-[:AWARDED_TO]-(:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) RETURN ag, 'prime' AS role
  UNION
  WITH r MATCH (r)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) RETURN ag, 'sub' AS role
}
RETURN ag.name AS agency, collect(DISTINCT role) AS roles ORDER BY agency
```

Counts and data-quality notes after the first import: see `notes/day1.md`.

## Data notes that affect queries (from the first import)
- `SetAside`: 1,158 of 1,886 prime rows leave the set-aside field blank (common for task orders under an IDV,
  where the set-aside sits on the parent contract). Blank = **no `SET_ASIDE_FOR` edge**. `NONE` = the record
  says no set-aside was used. So "awards with no set-aside" is `code = 'NONE'`, not "no edge".
- Stub awards (`stub: true`, 869 after Day 2): primes that are not in the prime file (performed outside the 5
  states, or outside the NAICS/date scope) but have a subaward in the graph. They have no `PSC` and no
  `SET_ASIDE_FOR`; `obligated` is USAspending's prime award amount. Their office, agency and awardee come from
  their **earliest** subaward report, because later reports sometimes name an administering DCMA office or a
  new holder after a novation (Day 2: 16 stubs had 2 offices, 9 had 2 awardees).
- The graph is wider than any one question. To ask about IT work only, filter the prime award:
  `WHERE EXISTS { (a)-[:CLASSIFIED_AS]->(n:NAICS) WHERE n.code IN ['541511','541512','541519'] }`.
  To ask about work done in the 5 states, filter `Subaward` by `PERFORMED_IN`; 2,244 of 3,554 subawards
  have no `PERFORMED_IN` edge because the report left place of performance blank.
- `Subaward` and subawardee `Place` are state level only (the subaward file has no county). A `Subaward`
  with no reported place of performance has no `PERFORMED_IN` edge.
- Subawardee flags come from SAM business types: `woman_owned`, `veteran_owned`, `sdvosb`, `minority_owned`.
  `small_business` is only known for firms that also hold a prime award in the sample (else null).
- A `Recipient` can have more than one `LOCATED_IN` edge when its address differs across rows.
- `Subaward.key` = `"<SAM report id>:<subaward number>"`.
- `Agency` and `SubAgency` are keyed on code. Display names come from the prime file; a code seen only in
  the subaward file gets a cleaned name (`org_name()` in `import.py`: "MISSILE DEFENSE AGENCY (MDA)" ->
  "Missile Defense Agency"). `import.py` fails the build if a subaward-file spelling is left.
- A few firms have `LOCATED_IN` edges to two states (address changed between rows), so a "based in"
  filter can include them for either state.

## Changelog
- 2026-12-01 v1: first version.
- 2026-12-01 v1.1: added "Data notes that affect queries" after the first import. No label, type or property renamed.
- 2026-12-01 v1.2 (Day 2 review, run early): example 5 rewritten (the old form hit the 256 MB value limit); agency name
  note added. No label, type or property renamed.
- 2026-12-02 v1.4: derived links written by Cypher at the end of the import (`DERIVE` in `import.py`): `TEAMED_WITH`
  (813) and `Family` + `IN_FAMILY` (47 families, 185 firms). Nothing existing renamed or changed; `verify()` checks every
  TEAMED_WITH against its contract chain. Store: 11,476 nodes, 36,930 relationships, 16.5 MB.
- 2026-12-02 v1.5: derived `Vehicle` + `UNDER` (463 umbrella contracts over 3,591 orders), keyed by the IDV id inside
  each order's award key. Nothing existing renamed or changed; `verify()` checks the order counts and the parent PIIDs.
  Store: 11,939 nodes, 40,521 relationships, 17.0 MB.
- 2026-12-01 v1.3 (Day 2 widening): 5 more prime NAICS, second pull `sub_home`, stub prime fields from the
  earliest subaward report. No label, type or property renamed; eval queries add explicit scope filters.
