# Day 2 notes (run Dec 1 2026, right after Day 1)

The review of the Day 1 work is in `notes/day2-review.md`. This file covers the Day 2 build.

## Known issues 2 and 3 (HANDOFF §4)
- **Issue 2 (sub-agency names differ between files): fixed.** Keys were already codes. `org_name()` in
  `teaming/import.py` now cleans names that only appear in the subaward file, and the import fails if a
  subaward-file spelling is left. 0 left after the rebuild.
- **Issue 3 (stub primes need `AWARDED_BY` / `AWARDED_TO`): held on Day 1, and broke when the data was
  widened.** With 869 stubs, 16 had two offices and 9 had two awardees across their subaward reports (an
  administering DCMA office, a novation such as Northrop Grumman -> Serco). Each stub now takes its prime
  fields from its earliest subaward report. `import.py` checks after every build that every Award has exactly
  one `AWARDED_BY`, exactly one `AWARDED_TO`, and reaches an Agency: 4,929 of 4,929.

## Widening the subaward data (issue 1)
Sizes from `POST /api/v2/search/spending_by_award_count/` (no key) before downloading, subcontracts:

| Option | Extra rows | Taken? |
|---|---|---|
| Day 1 baseline (IT NAICS, sub performed in 5 states) | 311 | — |
| (a) add NAICS 518210, 541330, 541611, 541690, 561210 (both files) | +596 subs, primes 1,938 -> 2,236 more | **Yes** (pull `core`) |
| (b) subawards to firms **based** in the 5 states, any place of work | 1,136 (IT NAICS only) | **Yes** (pull `sub_home`, all 8 NAICS: 3,429 rows) |
| (c) FY2022–FY2023 subawards | +892 | No: (a)+(b) fixed the gaps, and older years would blur "who is active now" |

Why (b) mattered most: 2,244 of the subaward reports have **no place of performance** (newer SAM.gov-era
reports). A place-of-performance filter can never find them, which is why Day 1 had 0 FY2026 subawards.

## Rebuild
`python teaming/fetch.py && python teaming/import.py --force`: fetch about 11 minutes on Dec 1 (core 4, sub_home 7; the
`sub_home` job was slow on the server side; Day 1's single pull took about 1 minute), import about 1 second.
Every node and relationship count matches the raw rows, and all four structural checks pass.

| | Day 1 | Day 2 |
|---|---|---|
| Prime awards (real + stub) | 1,952 (1,886 + 66) | 4,929 (4,060 + 869) |
| Subawards | 314 | **3,554** |
| Subaward dollars | $99.8M | $1.03B |
| Distinct subcontractors | 54 | **459** |
| Distinct primes with subawards | 31 | 268 |
| Firms that are both prime and sub | 9 | 65 |
| Subawards by FY 2024 / 2025 / 2026 | 268 / 46 / **0** | 1,349 / 1,320 / **885** |
| Largest sub's share (Sterling Computers) | 50% | 34% |
| Nodes / relationships | 3,426 / 12,293 | 11,429 / 35,932 |
| Store size | 5.3 MB | 16.3 MB |

Subawards by the subcontractor's home state (firms in brackets): SD 1,305 (24), MN 1,215 (220),
NE 533 (59), IA 441 (75), ND 83 (20). Day 1 had MN 12, IA 11, ND 2 by place of work.

## Eval after the rebuild
- `python eval/verify.py` (live USAspending API, value and pairs): **20/20 match**. No expected answer changed.
- `python eval/graph_check.py` (Cypher against the new store, exact-match rule): **20/20**. The queries now
  state the eval's scope (IT prime NAICS; subaward performed in the 5 states), because the graph is wider than
  the questions. Before the stub rule was settled, Q13 picked up Serco through a novated award; with the
  earliest-report rule it matches again. That rule was chosen for what the relationship names mean (see
  above), and the choice is recorded here because it also happens to keep Q13.

## Go / no-go: **GO**
- The thin, lopsided subaward side was the one risk. It is now 11x larger, covers all three fiscal years
  including FY2026, every state has 20+ local subcontractors, and no single firm is over 34%.
- The eval still passes 20/20 live and in the graph, and the store is 16.3 MB (far under GitHub's 100 MB).
- Remaining caveats: SD is still dominated by Sterling Computers (1,214 of 1,305 SD-based subawards);
  62% of subawards have no place of performance, so "work done in state X" questions see fewer rows than
  "firms based in state X" questions; subaward reports lag, so FY2026 will keep growing.

## Query templates (`queries/`)
10 parameterized templates, each a `.cypher` file with `// param:` defaults; `python queries/run.py --check`
runs all of them read-only (all return rows, 2–100 ms each on this store). They also run in the CLI with
`relate query --database store/teaming.rl --read-only --param name=value "$(cat queries/tNN_....cypher)"`.

| # | Question |
|---|---|
| T01 | Who buys what I sell here? (agencies by NAICS + state, with a proof path) |
| T02 | Who already wins it? (top primes, set-asides they won under) |
| T03 | Which set-aside awards are out there? (SBA, 8(a), WOSB, SDVOSB, HUBZone) |
| T04 | Which primes already subcontract to firms based in my state? (teaming partners, with path) |
| T05 | For one buyer: primes -> small / woman-owned / veteran-owned subs (full chain as path) |
| T06 | Where does one firm work, as prime and as sub? |
| T07 | Which buyers does a firm reach only through primes? |
| T08 | Which primes sub work in my NAICS to firms in my state? |
| T09 | Which local firms are both primes and subs? |
| T10 | Recompete radar: contracts ending soon, incumbent, known subs |
