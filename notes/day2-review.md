# Day 2 review of the Day 1 work (run Dec 1 2026, after Day 1)

Scope: `teaming/schema.md`, `teaming/fetch.py`, `teaming/import.py`, `store/teaming.rl`, `eval/`
(`questions.yaml`, `verify.py`, `score.py`), `README.md`, `docs/*.md`. Nothing was taken from the Day 1 notes
on trust: every count and answer below was re-run.

## What was re-run
- `python eval/verify.py` (live USAspending API, no key): **20/20 match** before and after the fixes.
- `python teaming/import.py --force` on the Day 1 download: every node and relationship count matches the raw
  rows (1,886 primes, 314 subawards, 66 stubs, 3,426 nodes, 12,293 relationships, 5.3 MB).
- HANDOFF §4.3 (every Award has one `AWARDED_BY` and one `AWARDED_TO`): **holds**, 1,952 of 1,952, and every
  Award rolls up to an `Agency`. This is now a check inside `import.py`, so every rebuild enforces it.
- New `eval/graph_check.py`: answers all 20 questions with Cypher against the store. **20/20 exact** (pairs
  included), before and after the fixes.

## Findings

| # | Finding | Severity | Fix | Check |
|---|---|---|---|---|
| 1 | **Agency names from the subaward file leaked into the graph** (HANDOFF issue 2 is real). 3 SubAgencies and 1 Agency had the subaward spelling: `MISSILE DEFENSE AGENCY (MDA)`, `DEFENSE HUMAN RESOURCES ACTIVITY`, `HOUSING AND URBAN DEVELOPMENT, DEPARTMENT OF`, `Department of Housing and Urban Development (HUD)`. Q18 and Q19 only passed because `score.py` normalizes names; a user or an exact name filter would see two spellings. | Medium | `org_name()` in `import.py` cleans names for codes seen only in the subaward file (keys were already codes; prime-file names still win). | `import.py` now fails the build if any Agency/SubAgency name is upper case, ends in `(ACRONYM)` or starts with `DEPT`. Run on the Day 1 store it finds exactly those 4 names; on the rebuilt store 0. |
| 2 | **`verify.py` never checked `pairs`.** Exact match for Q07, Q09, Q12, Q15, Q16, Q20 needs the prime -> sub pairs too, but the live check compared `value` only. Its `norm()` also sorted inside each pair, so (prime, sub) order was lost. | Medium | The six check functions return `pairs`; `main()` compares them; `norm()` keeps inner order. | Re-run: 20/20, pairs included. |
| 3 | **Nothing checked that the graph itself holds the expected answers.** `verify.py` checks the API; the Day 1 claim "every answer also matches the download" was a manual check. | Medium | New `eval/graph_check.py` (Cypher per question, scored with `score.py`'s exact rule). | 20/20 on the Day 1 store and on every rebuild. It is a data check, not the scored run. |
| 4 | **A second `fetch.py` run would make `import.py` load the old data.** File names carry a timestamp, old CSVs were never deleted, and `import.py` took `sorted(glob)[0]`, the oldest file. It also read only the first file of a split download. | Medium (latent; would bite on the first re-fetch) | `fetch.py` deletes old CSV/zip files before extracting; `import.py` reads every file listed in `MANIFEST.json` for each prefix. | Rebuild after the Day 2 re-fetch loads the new files (counts in `notes/day2.md`). |
| 5 | **Schema example 5 fails** with Relate's 256 MB value limit: two `OPTIONAL MATCH` paths multiply (Sterling: 407 x 158). | Low | Rewritten with `CALL { ... UNION ... }`. | Runs in ms; it is also query template T07. |
| 6 | **"Checked by hand" was overstated** in README, Devpost text, video script and checklist. The answers were checked by script against the live API and the raw download. | Low (honesty; judges can read `verify.py`) | Reworded to "checked against USAspending.gov's live API by `eval/verify.py`". | `grep -n "by hand" README.md docs/*.md` is empty. |
| 7 | README rebuild step `python teaming/import.py` exits with "exists; pass --force", because the store is committed. | Low | `--force` added. | Ran as written. |
| 8 | README step 4 was marked VERIFY. | Info | Ran `relate query --database store/teaming.rl --read-only --mode envelope "..."` on Relate 1.5.0: exit 0. VERIFY note removed. | — |
| 9 | `.venv` had no PyYAML, so `eval/` did not run in the project venv; `notes/ai-use.md` said "standard library only"; no `requirements.txt` (HANDOFF §5). | Low | `requirements.txt` (relate-db 1.5.0, PyYAML), PyYAML installed in `.venv`, ai-use corrected. | `pip install -r requirements.txt` then both eval scripts run in `.venv`. |
| 10 | `notes/ai-use.md` listed only Session A. | Low (contest rule: disclose AI use) | Rows added for Sessions B, C and this session. | — |
| 11 | The checklist's placeholder grep `<[A-Z_]*>` misses placeholders with digits (`<EXAMPLE_QUESTION_1>`) or a note. | Low | Pattern changed to `<[A-Z][A-Z0-9_]+([ >]|$)`. | Finds 52 placeholder lines vs 43 with the old one. |
| 12 | 4 firms have `LOCATED_IN` edges to two states (ATP GOV, Taylor Communications, Synergy Group JV, Impres Technology). | Low | Not fixed: both addresses are real rows. Documented in schema data notes. No eval answer changes. | — |
| 13 | `Recipient.small_business` is the first size code seen; a firm sized S on one award and O on another keeps whichever row came first. | Low | Not fixed (no question uses it yet). Noted here; revisit if a template filters on it. | — |
| 14 | Subawardee business types such as NATIVE AMERICAN OWNED, TRIBALLY OWNED and HISPANIC AMERICAN OWNED are not mapped to a flag; only MINORITY-OWNED BUSINESS sets `minority_owned`. | Low | Not fixed (no question uses it). | — |
| 15 | HANDOFF issue 3 (stubs need `AWARDED_BY`/`AWARDED_TO`) was already handled on Day 1, as the HANDOFF says. | Info | — | Now enforced by `import.py` (see above). |

## Checked and found correct
- Subaward keys: no duplicates and no empty report ids in 314 rows, so `Subaward` count = row count is meaningful.
- Every Office has a `PART_OF` to a SubAgency; no SubAgency points to two Agencies.
- Boolean flag merge in `Graph.node()` keeps a flag true once any row says true.
- Schema examples 1–4 and the three `notes/day1.md` queries run and return what the notes show.
- `score.py` normalization (suffixes, acronyms, the two sub-agency spellings) behaves as `eval/README.md` says.
- Tracked files contain no private machine names, `/Users/` paths, names or emails (scan in the Day 2 commit).
