<!--
DRAFT (Session C, Dec 1, 2026). Not final. Every <PLACEHOLDER> must be replaced with a measured
value or removed before submission. Commands marked "VERIFY" are planned, not yet tested.
Node and relationship names match teaming/schema.md v1 (Dec 1, 2026); re-check its Changelog before final.
-->

# Teaming Map
Ask which federal agencies buy what you sell, who already wins that work, and which prime contractors subcontract to small businesses like yours, and get back the exact chain of contract records that proves each answer.

## Use case
A 5 to 50 person firm that wants federal work usually starts with a spreadsheet export and a lot of guessing. The real questions span several hops:

- Which agencies buy the services I sell (my NAICS code) in my region?
- Who wins those awards today?
- Which of those prime contractors pass work down to small businesses through subawards?
- Which awards were set aside for small, woman-owned, veteran-owned or 8(a) firms?

A flat table can answer one hop at a time. Teaming Map answers the whole chain, and every answer comes with the path of contract records behind it, so a business-development person can check it on USAspending.gov.

Relationships that matter:

| From | Relationship | To | Why it matters |
|---|---|---|---|
| Award | AWARDED_BY | Office | Which contracting office is buying |
| Office → SubAgency → Agency | PART_OF | | Roll up from buying office to department |
| Award | AWARDED_TO | Recipient | Who wins the prime contract |
| Award | HAS_SUBAWARD | Subaward | Subcontracts reported under that prime |
| Subaward | SUBAWARDED_TO | Recipient | Who the prime hands work to |
| Award | CLASSIFIED_AS | NAICS / PSC | What is being bought |
| Award, Subaward | PERFORMED_IN | Place (county → PART_OF → state) | Where the work happens |
| Award | SET_ASIDE_FOR | SetAside | Which small-business set-aside was used |
| Recipient | LOCATED_IN | Place | Where the firm is based |

A firm is one Recipient node whether it is a prime, a sub or both, so a teaming chain is one path:
`(prime:Recipient)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)`.

Scope of the committed graph: prime contracts (award types A to D) and their reported subcontracts, any action dated FY2024 to FY2026, for IT, engineering, consulting and facilities-support work (NAICS 541511, 541512, 541519, 518210, 541330, 541611, 541690, 561210). Prime awards performed in South Dakota, Minnesota, Iowa, Nebraska or North Dakota, plus every subcontract performed in those states or won by a firm based there.

Measured result: on 20 questions whose answers are checked against USAspending.gov's live API, `teaming ask` answered 20/20 exactly versus 4/20 for keyword search (BM25) over the same rows as a flat CSV. The question router was written from those 20 questions, so we also reworded all 20 before running either system on the new wording: 18/20 vs 3/20. Flat search is faster (median 1.5 ms vs 55 ms per question); it just cannot link two records. Method, caveats and every answer with its path: [`eval/results.md`](eval/results.md).

## How it uses Relate
- Mode: single file (`store/teaming.rl`)
- Why this mode: one portable file that a judge or a small business can download, inspect and query with no server and no account. It is small enough to commit to Git (16.3 MB) and opens the same way from the CLI, from Python and from the MCP server.
- What the graph models: federal prime awards and their subawards as a connected graph. Nodes: Agency, SubAgency, Office, Award, Recipient, Subaward, NAICS, PSC, Place, SetAside. Relationships: AWARDED_BY, PART_OF, AWARDED_TO, HAS_SUBAWARD, SUBAWARDED_TO, CLASSIFIED_AS, PERFORMED_IN, SET_ASIDE_FOR, LOCATED_IN. Full property list: [`teaming/schema.md`](teaming/schema.md).

Relate features used:
- Cypher traversal over multi-hop paths (Agency → Award → Recipient → Subaward → small business). Each answer returns the path, not just a name.
- Read-only queries with JSON envelope output (`--read-only --mode envelope`).
- 10 parameterized Cypher templates in [`queries/`](queries/) (who buys, who wins, teaming partners, recompete radar, ...). Run them all with `python queries/run.py`, or one through the CLI: `relate query --database store/teaming.rl --read-only --param state=MN "$(cat queries/t04_teaming_partners.cypher)"`.
- MCP server (`relate serve --mcp stdio --read-only`) so Claude Code and other agents can query the same file.
- Full-text indexes (`CREATE FULLTEXT INDEX`, then `SEARCH ... IN (FULLTEXT INDEX ...)` in Cypher) over award, subaward, PSC and NAICS descriptions: "we sell cybersecurity services" finds the matching contracts, then the graph walks to their buyers, winners and the primes that sub that work out (`teaming ask`, templates T11 and T12).
- Transactions for the import (`teaming/import.py`).

## Setup and run
Prerequisites: macOS or Linux, Python 3.9+, Git. No API key and no account are needed for anything in this section.

Time to a first answer, measured on a fresh clone (Dec 1, 2026, macOS on Apple silicon): Relate install 3 s, clone + venv +
`pip install` about 6 s, first `teaming ask` under 1 s, so **about 1 minute** including reading. Docker path: about 35 s to build
and answer with the base image already pulled, so allow 1 to 2 minutes cold.

1. Install Relate 1.5.0 (the installer checks the signature and SHA-256):

   ```bash
   curl -sSfL https://relatedb.ai/install.sh | bash
   ```

   The installer puts `relate` in `~/.local/bin`. If that folder is not on your PATH (the installer says so), add it for this shell:

   ```bash
   export PATH="$HOME/.local/bin:$PATH"
   ```

   ```bash
   relate --version
   ```

   On first use Relate prints a one-line notice that it collects anonymous usage metrics; `relate telemetry off` turns that off.

2. Clone and set up Python:

   ```bash
   git clone <REPO_URL>
   ```

   ```bash
   cd relate-teaming-map && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && pip install .
   ```

   `pip install .` adds the `teaming` command. Without it, `python -m teaming ask "..."` works from the repo folder.

3. Ask a first question (uses the committed `store/teaming.rl`, read-only):

   ```bash
   teaming ask "Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?"
   ```

   Expected output (excerpt): the answer, then each prime -> sub pair with the contract path that proves it:

   ```text
   A (Primes subcontracting to firms based in the state): WESTON SOLUTIONS, INC., LOCKHEED MARTIN CORPORATION, ... (+36 more)
     - LOCKHEED MARTIN CORPORATION -> SUPERIOR ACCESS SOLUTIONS INC [63] ['MN']
         path: Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC
   ```

   `teaming ask --list` shows the 19 question shapes it understands; `--explain` prints the Cypher it ran.
   Another one: `teaming ask "Regency Consulting also works as a subcontractor. Under which prime, and for which sub-agency?"`

4. Run any Cypher directly against the store:

   ```bash
   relate query --database store/teaming.rl --read-only --mode envelope "MATCH (a:Agency) RETURN a.name LIMIT 5"
   ```

5. Use it from Claude Code over MCP (read-only). The repo ships a project-level [`.mcp.json`](.mcp.json) that runs:

   ```bash
   relate serve --mcp stdio --database store/teaming.rl --read-only
   ```

   Open Claude Code in the repo folder and approve the `teaming-map` server when asked (check with `claude mcp get teaming-map`).
   It exposes `read_cypher` (read-only; writes are refused) and `get_schema`. Try: "Using the teaming-map tools, which primes
   subcontract to Iowa-based firms? Show the contract path." The templates in `queries/` are good starting Cypher.

6. Rebuild the graph from public data (optional; USAspending prepares the download on request, 1 to 12 minutes, and import takes about 1 second):

   ```bash
   python teaming/fetch.py && python teaming/import.py --force
   ```

7. Re-run the evaluation (optional). `eval/verify.py` re-checks every expected answer against the live USAspending API;
   `eval/run_eval.py` runs graph vs flat and rewrites `eval/results.md`. The flat baseline reads the raw CSVs, so run step 6's
   `python teaming/fetch.py` first.

   ```bash
   python eval/verify.py && python eval/run_eval.py
   ```

Docker (optional; the steps above are the no-Docker path). Needs Docker with Compose; the image installs Relate and the Python package:

```bash
docker compose up
```

```bash
docker compose run --rm teaming ask "Which primes already subcontract to Iowa-based firms?"
```

```bash
docker compose run --rm --entrypoint relate teaming query --database store/teaming.rl --read-only "MATCH (n) RETURN count(n)"
```

## Where the data lives
- Persistent Relate store: [`store/teaming.rl`](store/teaming.rl) (single file, 16.3 MB, 11,429 nodes, 35,932 relationships).
- Raw downloads go to `data/raw/` and are not committed (rebuild with `teaming/fetch.py`).
- Evaluation questions and results: [`eval/`](eval/).

---

## Data sources
- [USAspending.gov](https://www.usaspending.gov/) public API and bulk downloads (prime awards and subawards). No key or account needed. Data is public U.S. government data. Pulled on Dec 1, 2026.
- No other third-party data.

## AI tools used
- Claude Code (Anthropic) helped write code, docs and the evaluation set. Every expected answer in the evaluation set is checked against USAspending.gov's live public API by `eval/verify.py` (anyone can re-run it), and against the committed graph by `eval/graph_check.py`. Details: [`notes/ai-use.md`](notes/ai-use.md).
- Relate's Claude Code skill (`relate skill install --agent claude-code`).

## Optional LLM (off by default)
Everything above works with no key. An optional layer turns a plain-English question into Cypher.

- Provider: <LLM_PROVIDER>
- Model: <LLM_MODEL>
- Where the key goes: copy `.env.example` to `.env` and set `<LLM_KEY_ENV_VAR>=your-key`. `.env` is gitignored; never commit a real key.
- Run: `<LLM_COMMAND>`
- No-cost local option: <OLLAMA_MODEL_OR_REMOVE>

## Built in the contest period
This project was started on Dec 1, 2026, after the Nov 11, 2026 start of the Relate by Neo4j Hackathon. No earlier code was reused. <REUSED_CODE_DISCLOSURE_IF_ANY>

Built by JustGreen Technology, Sioux Falls, SD. Relate is a product of Neo4j, Inc. This project is not endorsed by Neo4j.

## License
MIT. See [`LICENSE`](LICENSE).
