# Devpost submission text (DRAFT)

Draft by Session C, Dec 1, 2026. Do not post. The owner submits on Devpost.
Replace every <PLACEHOLDER> with a measured value, or cut the sentence.

**Try it in your browser (no install, no key):** https://jdog21232-tech.github.io/relate-teaming-map/

---

## Title
Teaming Map

## Tagline (Devpost limit: check field length before pasting)
Find who buys what you sell, who wins it, and which primes sub to firms like yours, with the contract path that proves it. 20/20 vs 4/20 for flat keyword search (18/20 vs 3/20 on reworded questions).

Short fallback: Federal teaming partners for small businesses, every answer a contract path.

## Description

### The problem
A 12-person IT firm in Sioux Falls wants federal work. Where does it start? USAspending.gov has the data, but the useful questions cross several tables at once: which agencies buy this service near me, who wins those awards, and which of those winners pass work down to small businesses. A spreadsheet answers one hop at a time. Teaming partners hide in the hops.

### Who it is for
Owners and business-development staff at 5 to 50 person firms looking for their first federal contract or their first teaming partner.

### What it does
Ask a question. Get an answer and the chain of contract records behind it:

> "Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?"
>
> Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> subaward 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC (prime: Lockheed Martin)

Every answer is a path through real award records, and the site links each one straight to its contract page on USAspending.gov. A "Contract details" button next to that link reads the contract live from USAspending's public API (no key): how it was bought, pricing, where the work happens, recent changes and the latest subawards. The answers themselves always come from the Relate graph.

Then it goes one step further than search: it tells you **who can introduce you**. Regency Consulting subs for General Dynamics IT; MetGreen Solutions also subs for GDIT and for Booz Allen Hamilton, so MetGreen is Regency's warm introduction to Booz Allen. The same network shows your **rivals** (firms that sub to the same primes) and each prime's **corporate family**. Click any firm in it for what the graph holds on that firm: its prime and sub work, the partners who connect it to you (with subawards and dollars on each link), its UEI and home city, and a link to its largest award. The public award data has no email, phone or contact person, and the window says so.

### What connects to what
- **Award** → AWARDED_BY → **Office** → PART_OF → **SubAgency** → PART_OF → **Agency** (who is buying)
- **Award** → AWARDED_TO → **Recipient** (who wins the prime)
- **Award** → HAS_SUBAWARD → **Subaward** → SUBAWARDED_TO → **Recipient** (which primes sub to which firms)
- **Award** → CLASSIFIED_AS → **NAICS** / **PSC** (what is being bought)
- **Award** / **Subaward** → PERFORMED_IN → **Place** (county → PART_OF → state)
- **Award** → SET_ASIDE_FOR → **SetAside** (which set-aside was used)
- **Recipient** → LOCATED_IN → **Place** (where the firm is based)
- **Recipient** → TEAMED_WITH → **Recipient** (derived: one link per prime → sub pair, with subaward count and dollars)
- **Recipient** → IN_FAMILY → **Family** (derived: firms that report the same parent company)
- **Award** → UNDER → **Vehicle** (derived: orders placed under the same umbrella contract, IDIQ or BPA)

A firm is one Recipient node whether it is a prime, a sub or both. That is what turns "who wins" and "who subs to whom" into one connected question.

Scope: prime contracts and their reported subcontracts, any action dated FY2024 to FY2026, IT, engineering, consulting and facilities-support NAICS codes; prime work performed in SD, MN, IA, NE and ND, plus every subcontract performed there or won by a firm based there. 11,939 nodes and 40,521 relationships in one 17.0 MB file.

### How it uses Relate
- **Single-file store** (`store/teaming.rl`) committed to the repo. One file, no server, no account.
- **Cypher path queries** behind a small CLI (`teaming ask`). Answers come back as paths, not scores.
- **MCP server** (`relate serve --mcp stdio --read-only`) so Claude Code can answer the same questions from the same file, with a one-page agent guide (`docs/AGENT_GUIDE.md`) that ships the meaning with the data: units, pitfalls and five tested queries.
- **Vector similarity plus traversal in one query:** "which primes sub to firms like mine?" builds a 0-1 fingerprint per firm at query time (NAICS mix, buyer mix, prime share, award size, volume), ranks lookalikes with `vector.similarity.cosine`, then follows each lookalike to the primes that already sub to it, with the contract path.
- **A teaming network built in Cypher:** at import, each 4-hop contract chain (prime ← award → subaward → sub) is collapsed into one `TEAMED_WITH` link: 813 working relationships. That turns three new questions into short walks: **"Who can introduce me?"** (you sub for A; a peer also subs for A and for B, so the peer is your warm introduction to B), **shortestPath** from your firm to any prime, and **"Who are my rivals?"** (firms that sub to the same primes). `Family` nodes group 47 corporate families, so Lockheed Martin's 8 separately filed business units read as one door. `Vehicle` nodes tie 3,591 task and delivery orders to their 463 umbrella contracts (IDIQ, BPA), so a sub sees the other orders its prime placed under the same umbrella and the firms that worked them. Import verifies every link against its contract chain, and the browser derives the same links live with the same Cypher.
- **Full-text search** over contract descriptions for "what I sell", then graph traversal to buyers, winners and primes.
- **Browser view:** Relate's WebAssembly build runs in the page, loads the teaming slice, and draws the contract path of the answer you pick. Live on GitHub Pages: https://jdog21232-tech.github.io/relate-teaming-map/

### Measured result
We wrote 20 questions and checked every answer against USAspending.gov's live public API with a script anyone can re-run (`eval/verify.py`). Graph queries got 20/20 right; keyword search over the same data as a flat CSV got 4/20. Because our question router was written from those questions, we reworded all 20 before running either system again: 18/20 vs 3/20. Flat search is faster (1.5 ms vs 56 ms median), but it cannot link a firm's prime contracts to its subcontracts. Questions, answers and scoring: `eval/` in the repo.

We also tested the agent guide: a fresh Claude Code session that could reach only the read-only MCP server, on 6 of the 2- and 3-hop questions, with and without the guide in the prompt. Accuracy was the same (5/6 both ways); with the guide the agent used 15 turns instead of 33 and cost $0.95 instead of $1.68 (one run each; `eval/agent-guide-results.md`).

### Works with no key
The store, the CLI and the MCP server need no API key. An optional layer lets a local Ollama model (qwen2.5:7b, free, no key) route questions the rules don't recognize; the graph still answers with the path. Any OpenAI-compatible endpoint can be set in `.env` (see `.env.example`); nobody needs to.

### What's next
- More states and NAICS codes: the fetch and import already take them; the store grows with each.
- Fix the two reworded questions the rule router still misses, and re-run the agent-guide test with more runs per question (one run each is noisy).
- Refresh on a schedule: subawards are reported months late, so recent quarters fill in over time.

## Built with
Relate (Neo4j), Cypher, Python, USAspending.gov API, Model Context Protocol (MCP), Claude Code, Docker

## Try it
- In your browser: https://jdog21232-tech.github.io/relate-teaming-map/ (Relate's WebAssembly build, no server, no key)
- Repo: https://github.com/jdog21232-tech/relate-teaming-map
- Judge tour (5 minutes): the "Judge tour" section at the top of the README: the browser link, six `teaming ask` questions with
  their real output, and one Claude Code MCP question (transcript: `eval/mcp-session.md`)
- Gallery: 12 images with captions in `docs/gallery/` (`CAPTIONS.md`); animated GIF `docs/img/demo.gif`
- Video (1:43): https://youtu.be/5iIFcea-0SA

## AI and third-party disclosure
- AI tools: Claude Code (Anthropic) helped write code, docs and the evaluation questions. All evaluation answers are checked against the live USAspending.gov API by `eval/verify.py`.
- Optional runtime LLM: Ollama with qwen2.5:7b (local), off by default. Its score is reported separately (`eval/results-llm.md`).
- Data: USAspending.gov public data (no key, no account). The site's "Contract details" window reads single contracts live from the same public API when clicked.
- Third-party tools: Relate 1.5.0 (Apache 2.0), relate-db 1.5.0, PyYAML.
- New project: started Dec 1, 2026, during the contest period. No earlier code reused.

## Team
JustGreen Technology, Sioux Falls, SD. Solo entry.

Relate is a product of Neo4j, Inc. This project is not endorsed by Neo4j.
