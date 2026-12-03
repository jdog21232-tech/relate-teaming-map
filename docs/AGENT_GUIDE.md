# Teaming Map: agent guide to `store/teaming.rl`

One page for an agent (or a person) querying the store over MCP (`read_cypher`, `get_schema`) or `relate query`.
Every Cypher block below is run against the store by `tests/test_agent_guide.py`.

## What is in it
U.S. federal prime contracts (award types A-D) and the subcontracts reported under them, from USAspending.gov, any
action dated FY2024-FY2026 (2023-10-01 to 2026-09-30). Prime NAICS: 541511, 541512, 541519 (= "IT"), 518210, 541330,
541611, 541690, 561210. Prime work performed in SD, MN, IA, NE, ND, plus every subaward performed there or won by a firm
based there. 4,929 Award (869 `stub`), 3,554 Subaward, 1,383 Recipient, 564 Office, 107 SubAgency, 38 Agency, 511 Place,
47 Family, 463 Vehicle.

```
(Agency)<-[:PART_OF]-(SubAgency)<-[:PART_OF]-(Office)<-[:AWARDED_BY]-(Award)-[:AWARDED_TO]->(Recipient)   prime
(Award)-[:HAS_SUBAWARD]->(Subaward)-[:SUBAWARDED_TO]->(Recipient)                                        sub
(Award)-[:CLASSIFIED_AS]->(NAICS|PSC)   (Award)-[:SET_ASIDE_FOR]->(SetAside)   (Recipient)-[:LOCATED_IN]->(Place)
(Award|Subaward)-[:PERFORMED_IN]->(Place {level:'county'})-[:PART_OF]->(Place {level:'state'})  (or straight to the state)
```
A firm is one Recipient whether prime, sub or both. Prime -> sub = `(prime)<-[:AWARDED_TO]-(a)-[:HAS_SUBAWARD]->(s)-[:SUBAWARDED_TO]->(sub)`.
Shortcut (derived at import from that chain): `(prime)-[:TEAMED_WITH {subawards, awards, dollars}]->(sub)`, 813 links, one per pair.
Use it for networks: `shortestPath((a:Recipient)-[:TEAMED_WITH*..6]-(b:Recipient))`, rivals = `(me)<-[:TEAMED_WITH]-(p)-[:TEAMED_WITH]->(r)`.
`(Recipient)-[:IN_FAMILY]->(Family {uei, name, members})`: 185 firms in 47 corporate families (same `parent_uei`, 2+ in the graph).
`(Award)-[:UNDER]->(Vehicle {piid, orders, url})`: 3,591 orders under 463 umbrella contracts (IDIQ, BPA), 2+ orders each.
Other orders under the same umbrella = `(a)-[:UNDER]->(v)<-[:UNDER]-(o)`; template T18.
Use the full chain when you need the award, the buyer or the dates; TEAMED_WITH carries only counts and dollars.

## Properties and what they mean
- `Award`: `piid` (contract number), `obligated` (US dollars obligated in total, float), `current_value`, `potential_value`
  (dollars), `start_date`/`end_date`/`last_action_date` (ISO strings, compare as strings), `fy` (int, fiscal year of
  `last_action_date`; FY2025 = 2024-10-01..2025-09-30), `description`, `url` (usaspending.gov page), `stub` (bool).
- `Subaward`: `amount` (dollars), `action_date`, `fy`, `number`, `description`. A subaward has no NAICS: filter on its
  prime `Award`'s NAICS.
- `Recipient`: `key` = UEI, `uei`, `name` (upper case as filed), `state`, `small_business` (from a prime award only, else
  null), `woman_owned`, `veteran_owned`, `sdvosb`, `minority_owned`, `sba_8a`, `hubzone` (bool or null).
- `Agency.code` (`'097'` DoD, `'047'` GSA, `'075'` HHS, `'036'` VA). `SubAgency.code`: `'2100'` Army, `'5700'` Air Force,
  `'1700'` Navy, `'4732'` GSA Federal Acquisition Service, `'7530'` CMS, `'97JC'` Missile Defense Agency, `'97AK'` DISA.
- `Place.key`: `'SD'` (state) or `'SD:MINNEHAHA'` (county). `SetAside.code`: `SBA`, `8AN`, `8A`, `WOSB`, `SDVOSBC`, `HZC`,
  `NONE`, ... `NAICS.code` and `PSC.code` are strings.

## Pitfalls (read before writing a query)
1. **"In a state" = place of performance**, through the county: `(a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'SD'})`.
   For a subaward use the subaward's own `PERFORMED_IN` (state level only). 2,244 of 3,554 subawards have **no**
   `PERFORMED_IN` (left blank in the report). **"Based in a state"** is the firm's `LOCATED_IN`, a different thing.
2. **One firm, several UEIs** (37 names, e.g. Leidos, Tetra Tech). Find a firm by name (`toUpper(r.name) CONTAINS 'LEIDOS'`),
   keep every match, and group answers by `name`, not by node.
3. **Match buyers by `code`, not name.** USAspending spells a sub-agency two ways ("DEPT OF THE AIR FORCE" vs "Department
   of the Air Force"); the store cleans names, but codes are the stable key. Agency = top department, SubAgency = Army, CMS ...
4. **Stub awards** (`stub:true`) are primes outside the prime file's scope that hold a subaward in the graph. They have
   office, awardee, NAICS and `obligated`, but no PSC and no set-aside. Count "prime awards in a state" on `{stub:false}`;
   for prime -> sub chains include stubs (many chains run only through them).
5. **Set-aside:** no `SET_ASIDE_FOR` edge = field left blank (common on task orders); `NONE` = "no set-aside used".
6. **Subaward reporting lags.** Primes report subawards months late, so FY2026 (885) and late FY2025 are undercounted vs
   FY2024 (1,349). Don't read a drop in recent subawards as a trend.
7. **IT means NAICS 541511/541512/541519.** The graph also holds engineering, consulting and facilities work; filter with
   `EXISTS { (a)-[:CLASSIFIED_AS]->(n:NAICS) WHERE n.code IN ['541511','541512','541519'] }`.

## What NOT to do
- **No unbounded or long variable-length paths** (`-[*]-`, `-[*..8]-`, `shortestPath`/`SHORTEST` with per-hop filters
  between firms). Recipients connect through big primes, so these explode, and `relate serve` has **no statement
  timeout**: the call never returns. Use the fixed shapes above; the only variable hops needed are `PART_OF*0..1`
  (county -> state) and `PART_OF*1..2` (office -> agency).
- Don't chain two `OPTIONAL MATCH` fan-outs on a big firm (rows multiply, Relate's 256 MB value limit). Use
  `CALL { ... UNION ... }` (example 4). Don't reuse the award's `AWARDED_BY` edge twice in one `MATCH`: filter with `EXISTS {}`.
- Don't invent a metric. Say what you counted (awards, subawards, dollars) and return the path that proves the answer.

## Five example questions
1. Which departments buy IT work performed in Nebraska, by dollars?
```cypher
MATCH (a:Award {stub:false})-[:CLASSIFIED_AS]->(n:NAICS) WHERE n.code IN ['541511','541512','541519']
MATCH (a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'NE'})
MATCH (a)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(:SubAgency)-[:PART_OF]->(ag:Agency)
WITH DISTINCT ag, a
RETURN ag.name AS department, count(a) AS awards, round(sum(a.obligated)) AS dollars ORDER BY dollars DESC
```
2. Every UEI of one firm, with its prime and sub counts.
```cypher
MATCH (r:Recipient) WHERE toUpper(r.name) CONTAINS 'LEIDOS'
RETURN r.name AS name, r.uei AS uei, r.state AS state,
       COUNT { (r)<-[:AWARDED_TO]-(:Award {stub:false}) } AS prime_awards, COUNT { (r)<-[:SUBAWARDED_TO]-(:Subaward) } AS subawards
```
3. On VA awards (sub-agency `3600`), which primes subcontracted work performed in Minnesota, to whom, with the path?
```cypher
MATCH p = (:Agency)<-[:PART_OF]-(:SubAgency {code:'3600'})<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)
          -[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
WHERE EXISTS { (s)-[:PERFORMED_IN]->(:Place {key:'MN'}) }
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WITH prime.name AS prime, sub.name AS sub, count(DISTINCT s) AS subawards, collect(p)[0] AS p
RETURN prime, sub, subawards, [x IN nodes(p) | coalesce(x.name, x.piid, x.number)] AS path
```
4. For one firm, which sub-agencies does it reach as prime and which as sub? (`CALL ... UNION` keeps roles apart)
```cypher
MATCH (r:Recipient) WHERE toUpper(r.name) CONTAINS 'LOGISTICS365'
CALL {
  WITH r MATCH (r)<-[:AWARDED_TO]-(:Award)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency) RETURN sa, 'prime' AS role
  UNION
  WITH r MATCH (r)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(:Award)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency)
  RETURN sa, 'sub' AS role
}
RETURN sa.code AS code, sa.name AS sub_agency, collect(DISTINCT role) AS roles ORDER BY sub_agency
```
5. Which primes subcontract to firms based in South Dakota, and how many local subs does each use?
```cypher
MATCH (sub:Recipient)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key:'SD'})
WITH DISTINCT sub
MATCH (prime:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub)
RETURN prime.name AS prime, count(DISTINCT sub) AS sd_subs, round(sum(s.amount)) AS sub_dollars
ORDER BY sd_subs DESC, sub_dollars DESC LIMIT 10
```
More shapes: `queries/t01..t13` (T13 ranks lookalike firms with `vector.similarity.cosine`, then follows them to primes).
