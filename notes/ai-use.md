# AI tools used to build Teaming Map (disclosure log)

Required by the Relate by Neo4j Hackathon rules. Add one line per tool, per session, as work happens.

| Date | Tool | Model | Used for | Files touched |
|---|---|---|---|---|
| 2026-12-01 | Claude Code (desktop app), Session A | Claude Opus 5.5 (`claude-opus-5-5`) | Wrote the graph schema, the USAspending fetch script, the Relate import script, ran test queries, wrote these notes. All code written during the contest period; nothing reused from earlier projects. | `teaming/schema.md`, `teaming/fetch.py`, `teaming/import.py`, `notes/day1.md`, `notes/ai-use.md`, `LICENSE` |
| 2026-12-01 | Claude Code (desktop app), Session B | Claude Opus 5.5 (`claude-opus-5-5`) | Wrote the 20-question eval set and its checks against the live USAspending API. | `eval/questions.yaml`, `eval/verify.py`, `eval/score.py`, `eval/README.md` |
| 2026-12-01 | Claude Code (desktop app), Session C | Claude Opus 5.5 (`claude-opus-5-5`) | Drafted the README, Devpost text, video script and judge checklist. | `README.md`, `docs/*.md` |
| 2026-12-01 | Claude Code (desktop app), Day 2 session | Claude Opus 5.5 (`claude-opus-5-5`) | Reviewed the Day 1 work and fixed what was wrong (review in `notes/day2-review.md`), added the graph-side eval check, widened the subaward data, rebuilt the store, wrote the Cypher query templates. | `teaming/*`, `eval/verify.py`, `eval/graph_check.py`, `queries/`, `notes/day2*.md`, `README.md`, `docs/*.md`, `requirements.txt` |
| 2026-12-01 | Claude Code (desktop app), Day 3 session | Claude Opus 5.5 (`claude-opus-5-5`) | Wrote the `teaming ask` CLI (rule router + Cypher, no LLM), the MCP project config, the flat keyword-search baseline, the paraphrase set and the scored eval run. | `teaming/ask.py`, `teaming/__main__.py`, `pyproject.toml`, `.mcp.json`, `eval/flat.py`, `eval/run_eval.py`, `eval/paraphrases.yaml`, `eval/results.md`, `eval/runs/`, `notes/day3.md` |
| 2026-12-01 | Claude Code (desktop app), Day 4 session | Claude Opus 5.5 (`claude-opus-5-5`) | Added full-text indexes and the "what I sell" question shapes and templates, Docker files, `.env.example`, and filled the build placeholders in README and docs. | `teaming/import.py`, `teaming/ask.py`, `queries/t11*`, `queries/t12*`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`, `README.md`, `docs/*.md`, `notes/day4.md` |
| 2026-12-01 | Claude Code (desktop app), Day 5 session | Claude Opus 5.5 (`claude-opus-5-5`) | Ran the fresh-clone test (no-Docker and Docker paths) and fixed the README steps that broke. | `README.md`, `docs/judge-checklist.md`, `notes/day5.md` |
| 2026-12-01 | Claude Code (desktop app), LLM + WASM session | Claude Opus 5.5 (`claude-opus-5-5`) | Built the optional LLM layer (`teaming/llm.py`, write guard and tests), the LLM-path eval, and the WebAssembly browser view (`web/`), and updated the docs. | `teaming/llm.py`, `teaming/ask.py`, `teaming/__main__.py`, `tests/`, `eval/run_llm.py`, `eval/results-llm.md`, `web/`, `README.md`, `docs/*.md`, `.env.example`, `notes/llm-and-wasm.md` |
| 2026-12-02 | Claude Code (desktop app), agent-guide session | Claude Opus 5.5 (`claude-opus-5-5`) | Wrote the one-page agent guide and its test, the "firms like mine" vector-similarity shape (T13) and its test, and ran the with/without-guide agent test: 12 fresh `claude -p` runs (default model) that could reach only the read-only MCP server; their raw answers are saved and scored with `eval/score.py`'s rules. | `docs/AGENT_GUIDE.md`, `teaming/ask.py`, `queries/t13_firms_like_mine.cypher`, `tests/`, `eval/agent_guide_run.py`, `eval/agent-guide-results.md`, `eval/runs/agent-guide/`, `README.md`, `docs/*.md` |
| 2026-12-01 | Relate agent skill (`relate skill install --agent claude-code`, Relate 1.5.0) | n/a (documentation bundle for the agent) | Gave Claude Code the Relate CLI, Cypher and Python reference | none |

## Third-party tools and data
- Relate 1.5.0 (Apache 2.0): CLI binary and `relate-db` Python package.
- USAspending.gov public API (`/api/v2/download/awards/`), U.S. Department of the Treasury. Public domain, no key.
- Python 3.9+: standard library, `relate-db`, and PyYAML (eval only). Versions in `requirements.txt`.
- `@relate/relate-wasm` 1.5.0 (Apache-2.0), vendored in `web/vendor/relate-wasm/` with its licence; npm tarball integrity checked against the registry (sha512).
- Ollama (MIT) and the qwen2.5:7b model, optional, local only.

## Runtime LLM use
The agent-guide test (`eval/agent_guide_run.py`) calls Claude Code non-interactively as the agent under test; it is an
evaluation, not part of the product, and it is not needed to run anything else.

Optional and off by default: `teaming ask --llm` can call a local Ollama model (qwen2.5:7b, Apache-2.0 per `ollama show --license`, run
locally, free, no key) to pick a question shape. Everything else, and the scored eval, runs with no LLM.
