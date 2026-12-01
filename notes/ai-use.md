# AI tools used to build Teaming Map (disclosure log)

Required by the Relate by Neo4j Hackathon rules. Add one line per tool, per session, as work happens.

| Date | Tool | Model | Used for | Files touched |
|---|---|---|---|---|
| 2026-12-01 | Claude Code (desktop app), Session A | Claude Opus 5.5 (`claude-opus-5-5`) | Wrote the graph schema, the USAspending fetch script, the Relate import script, ran test queries, wrote these notes. All code written during the contest period; nothing reused from earlier projects. | `teaming/schema.md`, `teaming/fetch.py`, `teaming/import.py`, `notes/day1.md`, `notes/ai-use.md`, `LICENSE` |
| 2026-12-01 | Relate agent skill (`relate skill install --agent claude-code`, Relate 1.5.0) | n/a (documentation bundle for the agent) | Gave Claude Code the Relate CLI, Cypher and Python reference | none |

## Third-party tools and data
- Relate 1.5.0 (Apache 2.0): CLI binary and `relate-db` Python package.
- USAspending.gov public API (`/api/v2/download/awards/`), U.S. Department of the Treasury. Public domain, no key.
- Python 3.9 standard library only (plus `relate-db`).

## Runtime LLM use
None so far. The graph, import and queries run with no API key and no LLM.
