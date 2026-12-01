# Day 4 notes (run Dec 1 2026, after Day 3)

## Full-text matching for "what I sell"
- `teaming/import.py` now creates 4 Relate full-text indexes after the data load: `award_text`, `subaward_text`,
  `psc_text`, `naics_text` (each `ON EACH [n.description]`), and fails the build if one finds nothing for
  "services". Build cost about 26 ms; a search about 15 ms. Store size unchanged at 16.3 MB.
- Relate 1.5.0 full-text query syntax, found by testing: plain words are ORed ("cybersecurity services" -> 1,014
  awards), `AND` works ("cybersecurity AND services" -> 6), `word*` prefix works, but phrases ("network cabling"
  in quotes) and `+word` are refused with a syntax error.
- `teaming ask` has 2 new shapes (19 in all): `what_i_sell_buyers` ("We sell cybersecurity services in Nebraska.
  Who buys it?") and `what_i_sell_primes` ("We provide network cabling. Which primes sub that work to
  Minnesota-based firms?"). The term is a quoted phrase or the words after "I/we sell / provide / offer / do".
  Filler words (services, support, solutions, ...) are dropped and the rest joined with AND; if no award matches
  every word it retries with any word. Empty results say "no matching records" instead of printing nothing.
- New templates: `queries/t11_what_i_sell.cypher` (buyers and winners) and `t12_primes_subbing_my_work.cypher`.
  `python queries/run.py --check`: 12/12 return rows.
- The new shapes trigger only on "sell / provide / offer / do" wording or a quoted phrase; the eval is unchanged:
  graph 20/20 vs flat 4/20, paraphrases 18/20 vs 3/20.

## Docker and no-Docker
- `Dockerfile` (python:3.12-slim-trixie + the Relate installer + `pip install .`), `docker-compose.yml`,
  `.dockerignore`. Tested here: `docker compose up` prints the example answer with paths; `docker compose run --rm
  teaming ask "..."` works; inside the image `relate --version` = v1.5.0, `relate query ... "MATCH (n) RETURN
  count(n)"` = 11,429, and `python queries/run.py --check` = 12/12.
- Two installer surprises, both fixed in the Dockerfile:
  1. The installer needs `ssh-keygen` (openssh-client) to verify the release signature; slim images lack it.
  2. **The relate binary needs glibc 2.39**, but `install.sh` only checks for 2.35 (`GLIBC_FLOOR=2.35`). On
     Debian bookworm (glibc 2.36) the install succeeds and then `relate` fails with "GLIBC_2.39 not found".
     Debian trixie (2.41) works. This looks like a Relate installer bug worth a `relate agent-feedback`
     report, **only with the owner's OK** (same as the `BEGIN` doc bug in HANDOFF §4.5).
- The no-Docker path is README steps 1–7 (venv + `pip install -r requirements.txt && pip install .`).

## Placeholders
- Filled from the build and the eval: node/relationship counts, store size, Relate and Python versions, libraries,
  data date, rebuild time, example questions and path output, MCP question, template count, the full-text
  feature, Docker steps, eval numbers (with the paraphrase result next to the headline everywhere it appears).
- Left for the owner: REPO_URL, VIDEO_URL, TEAM_MEMBERS, LLM_PROVIDER / LLM_MODEL / LLM_KEY_ENV_VAR / LLM_COMMAND /
  OLLAMA_MODEL_OR_REMOVE, WASM_BROWSER_VIEW, NEXT_STEPS, SCREENSHOT_LIST, FRESH_CLONE_MINUTES,
  REUSED_CODE_DISCLOSURE_IF_ANY.
- `.env.example` exists and says no key is needed (only an optional `TEAMING_STORE`). If an LLM layer ships, its
  key variable goes there.
