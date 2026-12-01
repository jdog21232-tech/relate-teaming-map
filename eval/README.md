# Teaming Map eval set

20 federal-contracting questions with answers checked against USAspending.gov public data.
We use it to measure one claim: the Relate graph answers these questions better than flat
keyword search. The result is reported as "graph X/20 vs flat Y/20" (exact match).

| File | What it is |
|---|---|
| `questions.yaml` | The 20 questions, expected answers, the API query that checks each one, date checked |
| `verify.py` | Re-checks every expected answer against the live USAspending API (no key, no account) |
| `score.py` | Scores a system's answers file: exact match and partial |
| `run_eval.py` | **The scored run**: graph (`teaming ask --scope eval`) vs flat keyword search, on the original and the paraphrase wording. Writes `results.md` and `runs/` |
| `flat.py` | The flat keyword-search baseline (BM25 over the raw CSV rows, no graph) |
| `paraphrases.yaml` | The same 20 questions reworded, written before either system ran on them |
| `results.md` | The latest scored run: headline numbers, per question, how to read them |
| `graph_check.py` | Answers all 20 with Cypher against `store/teaming.rl` and checks them with the exact-match rule. A data check that the shipped graph holds the expected answers, **not** the scored run (its queries were written knowing the questions) |

## Scope

The questions keep the Day 1 scope below. The graph is wider since Day 2 (more NAICS codes, and
subawards to firms based in the five states wherever the work was done), so graph queries for these
questions must filter to this scope; `graph_check.py` shows how. Scope of the questions:

- Prime contracts, award types A, B, C, D, plus the procurement subawards reported under them.
- Any action dated FY2024 to FY2026 (2023-10-01 to 2026-09-30).
- Place of performance SD, MN, IA, NE, ND.
- Prime award NAICS 541511, 541512, 541519 (IT services).

"In a state" means prime place of performance for a prime award, and subaward place of performance
for a subaward. "Based in a state" means the firm's own address (`LOCATED_IN` in the schema).

## The mix

| Hops | Count | Questions | Typical shape |
|---|---|---|---|
| 1 | 6 | Q01–Q06 | Who wins in a state? Which agency buys? Who gets the most subawards? |
| 2 | 8 | Q07–Q14 | Agency → prime → sub. A firm across two states. A firm as both prime and sub. |
| 3+ | 6 | Q15–Q20 | Agency → prime → sub → sub's home state. Prime-only vs sub-only reach. A sub's own prime work. |

A hop is one contract link on the proof path:

- agency → prime (a prime `Award`: `AWARDED_BY` + `AWARDED_TO`)
- prime → sub (a `Subaward`: `HAS_SUBAWARD` + `SUBAWARDED_TO`)
- firm → home state (`LOCATED_IN`)

Place of performance, NAICS and set-aside narrow a link. They are not hops. Each question in
`questions.yaml` has a `graph_path` written with the schema's labels, so the proof path is explicit.

## How the answers were checked

Checked on 2026-12-01, two independent ways. Both gave the same answer for all 20 questions.

1. **USAspending search API.** `POST https://api.usaspending.gov/api/v2/search/spending_by_award/`
   with `spending_level` `awards` or `subawards`. Each question has its own filter: state, NAICS,
   set-aside code, or awarding sub-agency. The `check.api` field says which. `verify.py` runs these
   queries live, so anyone can re-check: `python eval/verify.py` (or `python eval/verify.py Q07 Q18`).
   It compares `value` and, for questions that have them, the prime -> sub `pairs` (exact match needs both;
   before the Day 2 review it compared `value` only).
2. **USAspending Custom Award Download.** The same files the graph is built from
   (`teaming/fetch.py` → `data/raw/`: 1,886 prime contracts, 314 subawards on 2026-12-01).

Where a count differs between the two (the search API returns 1,938 primes in scope, the download 1,886),
`detail` shows both as "search / download". No answer changed because of it.

Some questions also have a `check.web` link to the usaspending.gov award or recipient page that holds
the proof.

The rule was: never invent an answer. Anything we could not check would be marked UNVERIFIED and replaced.
**None of the 20 needed replacing.** Two early drafts were swapped out before checking because they
overlapped other questions (an Air Force "primes → SD-based sub" question had the same answer as Q13;
a "primes who also subcontract" question was too close to Q11). They were replaced by Q15 and Q20.

Re-run `verify.py` before each scored run. USAspending data changes as agencies file late reports.
If an answer drifts, update `expected`, `detail` and `checked_on` together, and note it in the run's results.

## Scoring

Run a system on all 20 questions, write its answers to a YAML file, then:

```bash
python eval/score.py eval/answers-graph.yaml --detail
```

Answers file format (one entry per id; a missing id scores 0):

```yaml
Q01: "Sterling Computers Corporation"
Q05: ["Department of Defense", "Department of Health and Human Services"]
Q07:
  value: ["Booz Allen Hamilton Inc.", "General Dynamics Information Technology, Inc."]
  pairs: [["Booz Allen Hamilton Inc.", "Roboflow, Inc"]]
Q18: ["Northrop Grumman Systems Corporation", "Missile Defense Agency"]
```

### Name matching (both scores)

Names are compared after normalizing: upper case, `(ACRONYM)` dropped, punctuation dropped, trailing
company suffixes dropped (INC, LLC, CORP, CORPORATION, ...). The two USAspending spellings of a sub-agency
(e.g. "DEPT OF THE AIR FORCE" and "Department of the Air Force") count as the same.
Sub-agency `code` values are in `questions.yaml` for systems that answer by code.

### Exact match (the headline number)

1 point if the answer is exactly right, else 0.

- `single`: the one name matches.
- `set`: the set of names is equal. No missing names, no extra names.
- Questions with `pairs` ("...and to whom?"): the `value` set **and** the prime → sub pairs are both equal.
- `pair` (Q18): both elements right, in order.

### Partial credit (the secondary number)

A score from 0 to 1 per question, summed to a total out of 20.

- `single`: same as exact (0 or 1).
- `set`: F1 of the answer set vs the expected set (precision and recall over names).
- Questions with `pairs`: the average of F1 on `value` and F1 on `pairs`.
- `pair` (Q18): share of the two elements that are right (0, 0.5 or 1).

`score.py` prints exact and partial totals, and both broken down by hop count. Report both. Example:
"graph 17/20 exact (18.4 partial), flat 6/20 exact (9.1 partial)".

### Fair-test rules

- Freeze `questions.yaml` before the scored run. Don't tune query templates or prompts on the expected answers.
- Both systems get the same question text, the same data snapshot and the same time limit.
- Save each system's raw output next to its answers file, so every score can be traced.
- A graph answer only counts if it returns the path that proves it (that is the product's promise).
  Record any answer that was right but had no path.

## Known data quirks (useful for the graph import too)

- **Sub-agency names differ between files.** The prime file says "Department of the Air Force"; the
  subaward file says "DEPT OF THE AIR FORCE" and adds acronyms like "(MDA)". The codes match
  (5700, 2100, 1700, 4732, 7530, 97JC ...). Match sub-agencies by code.
- **Some big firms have more than one UEI** (for example General Dynamics Information Technology and
  Northrop Grumman). Firm questions are scored on names, not UEIs.
- **Many primes in subaward rows are outside the prime file.** 176 of 314 subawards (download of
  2026-12-01) sit under a prime award performed outside the five states (mostly VA and MD), while the
  subaward itself was performed inside. In the schema these are `stub` awards. Q07, Q09, Q12, Q14,
  Q15, Q16 and Q18 run only through stubs; Q13 and Q19 mostly; Q06, Q08 and Q20 partly. So stubs need
  `AWARDED_BY` and `AWARDED_TO` too.
- **Search API vs download counts differ slightly** (see above). Answers don't.
