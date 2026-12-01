# Day 3 notes (run Dec 1 2026, after Day 2)

## Result
- **Graph 20/20 vs flat keyword search 4/20 exact** (partial 20.0 vs 10.9). On a paraphrase set written
  before either system ran on it: **18/20 vs 3/20**. Median per question: graph 55 ms, flat 1.5 ms.
  Full table and caveats: `eval/results.md`; every answer, path and Cypher: `eval/runs/`.
- `teaming ask "<question>"` prints the answer, the evidence rows and one proof path per row. No LLM, no key.
- MCP: `.mcp.json` (project level, this repo only) runs `relate serve --mcp stdio --database store/teaming.rl
  --read-only`. Tested over stdio; Claude Code lists it as a project server, pending the owner's approval.

## `teaming ask` (`teaming/ask.py`, `teaming/__main__.py`)
- Install: `pip install -r requirements.txt && pip install .` gives a `teaming` command; or run
  `python -m teaming ask "..."` from the repo with no install. `pip install -e .` fails on the venv's pip 21.2
  (no editable installs from pyproject.toml alone), so the store path is found from the working folder
  (`./store/teaming.rl`, or `$TEAMING_STORE`).
- How it answers: (1) entities are looked up in the graph's own names: the 5 states (by name or code; "X-based"
  / "based in X" means home state), 6-digit NAICS codes, set-aside codes and names, agencies and sub-agencies
  (longest name match; "Air Force", "Army", "Navy" work), firms (normalized name, so all UEIs of a firm count);
  (2) wording rules pick one of 17 question shapes (`teaming ask --list`); (3) that shape's Cypher runs read-only.
  `--explain` prints the entities, parameters and Cypher. `--scope eval` adds the eval's scope (IT NAICS, 5 states)
  when a question does not name its own; the default `--scope all` uses the whole graph.
- Honest limits: the wording rules were written from the 20 eval questions, so the 20/20 is in-sample. The
  paraphrase set is the fairer number. Its two misses: Q01 ("the largest number of" is not a "most" cue, so no
  shape matched) and Q13 ("works as a subcontractor ... Under which primes?" was routed to the prime + sub-agency
  pair shape). The router was **not** changed after the paraphrase run, so 18/20 stays an honest number.
  A question outside the 17 shapes gets "No question shape matched"; the templates in `queries/` and MCP cover the rest.

### Bugs found while building it (expected answers were used only to find these)
1. **Relationship uniqueness:** filtering the buyer with a second `(a)-[:AWARDED_BY]->...` pattern in the same
   `MATCH` as the chain returned 0 rows, because one MATCH may not use a relationship twice. Fixed by naming the
   sub-agency in the chain and putting the buyer filter in `WHERE EXISTS { }`.
2. **Memory limit:** `collect(p)[0]` over every path for Sterling (1,214 subawards) hit Relate's 256 MB value
   limit. Fixed with `CALL { WITH r MATCH p = ... RETURN p LIMIT 1 }`.
3. **Pair order:** for "which firms were subcontractors" the pairs came out (sub, prime); the eval's pairs are
   always (prime, sub). Fixed for that shape.

## Flat baseline (`eval/flat.py`)
- Same raw rows the graph is built from (`data/raw/*/`), filtered to the same eval scope: 2,200 rows.
- BM25 over each row's text, top K = 20 (fixed before the first run). The question's wording picks which column
  to read; "the most" takes the most frequent value (or the largest dollar sum).
- One fix after the first run, which made the baseline **stronger**: it chose the column from anywhere in the
  question, so "subcontractors on Department of the Navy awards" read the department column. It now uses the
  leading clause first. Exact stayed 4/20; partial rose 9.2 -> 10.9.
- Where flat wins or ties: single-row questions (Q01, Q03, Q06, Q18: the subaward row already carries the prime
  and its sub-agency). Where it fails: anything that links two rows (Q10, Q11, Q19, Q20), or where the top 20
  keyword hits are not all the rows that matter (set questions).

## MCP check (stdio, by hand)
- `initialize` -> server `relate-mcp` 1.5.0. Tools: `read_cypher` (statement, parameters, timeout_seconds) and
  `get_schema`.
- `read_cypher` with `queries/t04_teaming_partners.cypher` and `{"state": "IA"}` returned the rows with proof paths.
- A write (`CREATE (:X)`) is refused: "Only MATCH queries are allowed for read-query".
- `claude mcp get teaming-map` (run in the repo): "Scope: Project config (shared via .mcp.json)", status
  **pending approval**. The owner approves it once in Claude Code. No user-level settings were changed.
