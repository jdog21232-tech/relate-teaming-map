# Devpost submission text (DRAFT)

Draft by Session C, Dec 1, 2026. Do not post. The owner submits on Devpost.
Replace every <PLACEHOLDER> with a measured value, or cut the sentence.

---

## Title
Teaming Map

## Tagline (Devpost limit: check field length before pasting)
Find who buys what you sell, who wins it, and which primes sub to firms like yours, with the contract path that proves it. <GRAPH_SCORE>/<EVAL_N> vs <FLAT_SCORE>/<EVAL_N> for flat search.

Short fallback: Federal teaming partners for small businesses, every answer a contract path.

## Description

### The problem
A 12-person IT firm in Sioux Falls wants federal work. Where does it start? USAspending.gov has the data, but the useful questions cross several tables at once: which agencies buy this service near me, who wins those awards, and which of those winners pass work down to small businesses. A spreadsheet answers one hop at a time. Teaming partners hide in the hops.

### Who it is for
Owners and business-development staff at 5 to 50 person firms looking for their first federal contract or their first teaming partner.

### What it does
Ask a question. Get an answer and the chain of contract records behind it:

> "<EXAMPLE_QUESTION_1>"
>
> <EXAMPLE_PATH_OUTPUT>

Every answer is a path through real award records, so you can check each step on USAspending.gov.

### What connects to what
- **Award** → AWARDED_BY → **Office** → PART_OF → **SubAgency** → PART_OF → **Agency** (who is buying)
- **Award** → AWARDED_TO → **Recipient** (who wins the prime)
- **Award** → HAS_SUBAWARD → **Subaward** → SUBAWARDED_TO → **Recipient** (which primes sub to which firms)
- **Award** → CLASSIFIED_AS → **NAICS** / **PSC** (what is being bought)
- **Award** / **Subaward** → PERFORMED_IN → **Place** (county → PART_OF → state)
- **Award** → SET_ASIDE_FOR → **SetAside** (which set-aside was used)
- **Recipient** → LOCATED_IN → **Place** (where the firm is based)

A firm is one Recipient node whether it is a prime, a sub or both. That is what turns "who wins" and "who subs to whom" into one connected question.

Scope: prime contracts and their reported subcontracts, any action dated FY2024 to FY2026, IT, engineering, consulting and facilities-support NAICS codes; prime work performed in SD, MN, IA, NE and ND, plus every subcontract performed there or won by a firm based there. <NODE_COUNT> nodes and <REL_COUNT> relationships in one <STORE_SIZE_MB> MB file.

### How it uses Relate
- **Single-file store** (`store/teaming.rl`) committed to the repo. One file, no server, no account.
- **Cypher path queries** behind a small CLI (`teaming ask`). Answers come back as paths, not scores.
- **MCP server** (`relate serve --mcp stdio --read-only`) so Claude Code can answer the same questions from the same file.
- <FULLTEXT_OR_VECTOR_FEATURE — only if shipped>
- <WASM_BROWSER_VIEW — only if shipped>

### Measured result
We wrote <EVAL_N> questions and checked every answer against USAspending.gov's live public API with a script anyone can re-run (`eval/verify.py`). Graph queries got <GRAPH_SCORE>/<EVAL_N> right. Keyword search over the same data as a flat CSV got <FLAT_SCORE>/<EVAL_N>. Median time: <GRAPH_MEDIAN_MS> ms vs <FLAT_MEDIAN_MS> ms. Questions, answers and scoring: `eval/` in the repo.

### Works with no key
The store, the CLI and the MCP server need no API key. An optional plain-English layer uses <LLM_PROVIDER> <LLM_MODEL>; the key goes in `.env` (see `.env.example`).

### What's next
<NEXT_STEPS — e.g. more states and NAICS codes; keep honest and short>

## Built with
Relate (Neo4j), Cypher, Python, USAspending.gov API, Model Context Protocol (MCP), Claude Code, <OTHER_STACK_ITEMS>

## Try it
- Repo: <REPO_URL>
- Video: <VIDEO_URL>

## AI and third-party disclosure
- AI tools: Claude Code (Anthropic) helped write code, docs and the evaluation questions. All evaluation answers are checked against the live USAspending.gov API by `eval/verify.py`. <OTHER_AI_TOOLS>
- Optional runtime LLM: <LLM_PROVIDER> <LLM_MODEL>, off by default.
- Data: USAspending.gov public data (no key, no account).
- Third-party tools: Relate <RELATE_VERSION> (Apache 2.0), <PYTHON_LIBRARIES>.
- New project: started Dec 1, 2026, during the contest period. No earlier code reused.

## Team
JustGreen Technology, Sioux Falls, SD. <TEAM_MEMBERS>

Relate is a product of Neo4j, Inc. This project is not endorsed by Neo4j.
