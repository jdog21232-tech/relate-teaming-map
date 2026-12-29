# Teaming Map
Ask which federal agencies buy what you sell, who already wins that work, and which prime contractors subcontract to small businesses like yours, and get back the exact chain of contract records that proves each answer.

![teaming ask prints the answer, then draws the contract path: Department of Defense, Army, contracting office, prime award, subaward, Minnesota subcontractor](docs/img/demo.gif)

**Try it in your browser (no install):** https://jdog21232-tech.github.io/relate-teaming-map/

**Demo video (1:51):** https://youtu.be/XQzKlzMMRvA

## Market research briefs (new, Dec 2026)
The page now opens on a **Research** tab built for a government buyer doing market research. Type a question in plain English
("Who buys engineering services in Minnesota?", "Small-business sources for engineering services in Nebraska", "Who could
introduce us to Regency Consulting?") and get back a brief: who buys it, who holds the work today, set-aside history,
small-business sources and teaming. **Each table row cites up to three of its largest award records** with numbered
links to their public USAspending.gov pages, and every total comes from a read-only query printed under Method.

- **Check how it was read.** The question becomes visible filters (NAICS, place of performance, set-aside, buyer, fiscal
  years, description words). Remove any of them with one click or edit them all in a form; the report re-runs in about 0.2 s.
  When a topic maps to a broader code, the brief says so: no NAICS code is cybersecurity-only, so "cyber" is read as the
  general IT codes 541512/541519 with a note to narrow it with description words.
- **Dollars are award lifetimes.** Every dollar total is USAspending's total obligated amount for each award since it began,
  not one year's spending; the fiscal year is the year of an award's latest action, and a year filter reads "Latest action in
  FY2024". The brief says so in its summary line, column headings, KPI label and Method.
- **Honest refusals.** Forecasts, budgets, prices, labour rates and sensitive data are refused with the reason. States,
  years or NAICS codes outside the data say what the coverage is instead of guessing. An empty result says which filter to drop.
- **Export.** Download the brief as Markdown (sections: question and scope, summary, five tables, numbered sources, method
  and limits), the tables as CSV, or print it to PDF. A link with `?q=` re-runs the same question.
- **Whole market in the tab.** All 4,060 prime awards (not just the ones with subcontracts) plus every subaward, recipient,
  buyer, NAICS and set-aside: 10,648 nodes and 30,024 links (`web/data/market.json`, 4.5 MB, about 0.85 MB compressed; the page derives 813 teaming links on load),
  loaded into Relate WebAssembly in about 5 s with a progress bar. A service worker keeps an offline copy after the first visit
  (checked on localhost; not yet checked on the GitHub Pages copy).
- **Same answers everywhere.** The command line gives the identical brief:

  ```bash
  teaming report "Who buys engineering services in Minnesota?" --format md --out brief.md
  teaming report --naics 541330 --state NE --focus small --format json
  ```

  The Cypher, the question reader's word lists and the buyer names live once in `teaming/report.py`;
  `web/export_market.py` ships them to the page, `web/research.js` is a line-for-line port of the reader and Markdown
  writer, and `tests/test_report.py` runs both on 23 questions and requires the same filters, figures and Markdown.
- **Optional local model.** If the built-in reader cannot read a question, a model on your own machine (Ollama on
  127.0.0.1, e.g. `qwen3:8b`; `--llm` refuses any non-loopback address) may fill the same filter form (`teaming report --llm`, or the toggle on the page). It never writes
  the answer; its picks are checked against the known codes and buyers, and every figure still comes from the records.

Design: the existing JustGreen tokens (dark green, gold accent, Inter and JetBrains Mono), patterns named after
Component Gallery / shadcn/ui conventions (search bar, chips, data table, disclosure), hand-written in plain CSS and JS with
no new library.

## Five-minute tour
1. **Browser (1 min).** Open https://jdog21232-tech.github.io/relate-teaming-map/ and tap a sample question on the Research tab for a cited market research brief. Then open **Teaming paths**: Relate's WebAssembly build loads the teaming
   slice (5,779 nodes, 11,468 relationships, including 813 teaming links and 147 umbrella contracts it derives on load) in your browser in under a second.
   Pick a state and a department; click any prime → sub pair to see its six-record contract path with a one-click link to the
   contract on USAspending.gov, the Cypher that found it, the **teaming network** around that firm (warm introductions, rivals, other orders under the same umbrella contract,
   the prime's corporate family) and a live graph of that answer you can drag, zoom and expand node by node. The "The plan" tab sums up the problem, pipeline and test results.
2. **CLI (3 min).** After [Setup](#setup-and-run) steps 1 to 2 (1 to 3 minutes), paste these. Output below is real, captured Dec 2, 2026
   (trimmed to the first rows).

   Multi-hop, 5 relationships from department to sub:

   ```bash
   teaming ask "Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?"
   ```
   ```text
   A (Primes subcontracting to firms based in the state): WESTON SOLUTIONS, INC., LOCKHEED MARTIN CORPORATION, ... (+36 more)
     - LOCKHEED MARTIN CORPORATION -> SUPERIOR ACCESS SOLUTIONS INC [63] ['MN']
         path: Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC
   (70 rows, 105 ms, shape: primes_subbing_to_based)
   ```

   A firm that is both prime and sub, and who it subs for:

   ```bash
   teaming ask "Regency Consulting also works as a subcontractor. Under which prime, and for which sub-agency?"
   ```
   ```text
   A (Prime and sub-agency this firm subcontracts for): NORTHROP GRUMMAN SYSTEMS CORPORATION / Missile Defense Agency
     - NORTHROP GRUMMAN SYSTEMS CORPORATION -> Missile Defense Agency [10]
         path: Department of Defense -> Missile Defense Agency -> MISSILE DEFENSE AGENCY (MDA) -> HQ085421F0029 -> 5300164721 -> REGENCY CONSULTING INC
   (2 rows, 83 ms, shape: prime_and_buyer_for_sub)
   ```

   Who can introduce me? (the teaming network: 813 derived TEAMED_WITH links, one per prime -> sub pair):

   ```bash
   teaming ask "Who can introduce Regency Consulting to new primes?"
   teaming ask "Who can introduce Regency Consulting to Booz Allen Hamilton?"
   ```
   ```text
   A (Primes you could be introduced to, and who can introduce you): ACCENTURE FEDERAL SERVICES LLC, BOOZ ALLEN HAMILTON INC., ...
     - ACCENTURE FEDERAL SERVICES LLC [3] ['ask: LOGISTICS365 INC', 'or WEST PUBLISHING CORPORATION']
         path: REGENCY CONSULTING INC -> GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC. -> LOGISTICS365 INC -> ACCENTURE FEDERAL SERVICES LLC
   (15 rows, 25 ms, shape: warm_intros)

   A (Shortest chain of teaming partners from your firm to this one): BOOZ ALLEN HAMILTON INC.
     - BOOZ ALLEN HAMILTON INC. [3] ['via: GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC., then METGREEN SOLUTIONS INC']
         path: REGENCY CONSULTING INC -> GENERAL DYNAMICS INFORMATION TECHNOLOGY, INC. -> METGREEN SOLUTIONS INC -> BOOZ ALLEN HAMILTON INC.
   (1 rows, 7 ms, shape: intro_path)
   ```
   Regency subs for General Dynamics IT; MetGreen also subs for GDIT and for Booz Allen, so MetGreen is the warm introduction.
   Also: `teaming ask "Who are Superior Access Solutions' rivals?"` (firms that sub to the same primes) and
   `teaming ask "Which companies are in Lockheed Martin's corporate family?"` (8 business units that file separately).

   Firms like mine (vector similarity, then traversal, in one Cypher query):

   ```bash
   teaming ask "Which primes already subcontract to firms like Regency Consulting?"
   ```
   ```text
   A (Primes that already sub to firms like this one (lookalike -> prime)): CONSOLIDATED NUCLEAR SECURITY LLC, KRATOS TECHNOLOGY & TRAINING SOLUTIONS, INC., ... (+10 more)
     - CONSOLIDATED NUCLEAR SECURITY LLC -> METGREEN SOLUTIONS INC [5] ['like your firm: 0.99']
         path: Department of Energy -> Department of Energy -> NNSA MO CONTRACTING -> DENA0001942 -> 4300202257 -> METGREEN SOLUTIONS INC
   (25 rows, 254 ms, shape: firms_like_mine)
   ```

   What I sell (full-text index, then the graph):

   ```bash
   teaming ask "We sell cybersecurity in Minnesota. Which primes sub that work out?"
   ```
   ```text
   A (Primes that sub out work matching your words): SCIENCE APPLICATIONS INTERNATIONAL CORPORATION, DELOITTE CONSULTING LLP, ...
     - SCIENCE APPLICATIONS INTERNATIONAL CORPORATION [26] ['AVITURE INC', 'SHYFT SOLUTIONS LLC', 'MCCALLIE ASSOCIATES, INC.']
         path: Department of Defense -> Department of the Air Force -> FA4600  55 CONS  PKP -> FA460025F0035 -> KGM-SK0051 -> AVITURE INC
   (7 rows, 14 ms, shape: what_i_sell_primes)
   ```

   It says when it can't answer, instead of guessing:

   ```bash
   teaming ask "What will the Army spend on cloud hosting next year?"
   ```
   ```text
   No question shape matched. Try `teaming ask --list` for the kinds of questions it answers.
   ```

   Optional, needs [Ollama](#optional-llm-off-by-default) with `qwen2.5:7b` (no key; first call about 45 s while the model loads):

   ```bash
   teaming ask --llm "In South Dakota, which company has won the largest number of IT prime contracts since FY2024?"
   ```
   ```text
   A (Firm with the most prime awards): STERLING COMPUTERS CORPORATION
     - STERLING COMPUTERS CORPORATION [407]
         path: Department of Transportation -> Federal Railroad Administration -> 693JJ6 FEDERAL RAILROAD ADMIN -> 693JJ620F000045 -> STERLING COMPUTERS CORPORATION
   (1 rows, 3120 ms, shape: top_prime_by_count, chosen by ollama:qwen2.5:7b)
   ```
3. **MCP (1 min).** Open Claude Code in the repo folder, approve the `teaming-map` server, and ask: "Using the teaming-map
   tools, which primes subcontract to Iowa-based firms? Show the contract path." In our recorded run it made 4 read-only
   MCP calls (`get_schema`, then 3 `read_cypher`; 0 writes) and answered with a table of primes, Iowa subs and award IDs, for
   example Booz Allen Hamilton: $10.7M to six Iowa firms, including Iowa State Univ (Ames) $5.0M and Rockwell Collins (Cedar Rapids)
   $4.0M, citing GSA award `47QFCA20F0032`. Full transcript with every Cypher
   statement: [`eval/mcp-session.md`](eval/mcp-session.md).

Proof of the headline number: [`eval/results.md`](eval/results.md). Gallery images and captions: [`docs/gallery/`](docs/gallery/).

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

Scope of the committed graph: prime contracts (award types A to D) and their reported subcontracts, any action dated FY2024 to FY2026, for IT, engineering, consulting and facilities-support work (NAICS 541511, 541512, 541519, 518210, 541330, 541611, 541690, 561210). Prime awards performed in South Dakota, Minnesota, Iowa, Nebraska or North Dakota, plus every subcontract performed in those states or won by a firm based there. Award dollars are each award's lifetime total obligated amount (USAspending `total_obligated_amount`), so long-running awards that started before FY2024 carry their earlier years.

Measured result: on 20 questions whose answers are checked against USAspending.gov's live API, `teaming ask` answered 20/20 exactly versus 4/20 for keyword search (BM25) over the same rows as a flat CSV. The question router was written from those 20 questions, so we also reworded all 20 before running either system on the new wording: 18/20 vs 3/20. Flat search is faster (median 1.5 ms vs 56 ms per question); it just cannot link two records. Method, caveats and every answer with its path: [`eval/results.md`](eval/results.md).

## How it uses Relate
- Mode: single file (`store/teaming.rl`)
- Why this mode: one portable file that a reviewer or a small business can download, inspect and query with no server and no account. It is small enough to commit to Git (17.0 MB) and opens the same way from the CLI, from Python and from the MCP server.
- What the graph models: federal prime awards and their subawards as a connected graph. Nodes: Agency, SubAgency, Office, Award, Recipient, Subaward, NAICS, PSC, Place, SetAside, Family, Vehicle. Relationships: AWARDED_BY, PART_OF, AWARDED_TO, HAS_SUBAWARD, SUBAWARDED_TO, CLASSIFIED_AS, PERFORMED_IN, SET_ASIDE_FOR, LOCATED_IN, plus three derived at import: TEAMED_WITH (prime firm -> sub firm, with subaward count and dollars), IN_FAMILY (firm -> corporate Family) and UNDER (order -> its umbrella contract Vehicle, IDIQ or BPA). Full property list: [`teaming/schema.md`](teaming/schema.md).

![Graph model: node labels and relationship types with counts from store/teaming.rl](docs/img/graph-model.svg)

Relate features used:
- Cypher traversal over multi-hop paths (Agency → Award → Recipient → Subaward → small business). Each answer returns the path, not just a name.
- Read-only queries with JSON envelope output (`--read-only --mode envelope`).
- A teaming network written by Cypher at import: `TEAMED_WITH` collapses each 4-hop contract chain (prime <- award -> subaward -> sub)
  into one link with its subaward count and dollars, so "who can introduce me", "who are my rivals" and `shortestPath` between
  two firms become short walks over 813 working relationships. `Family` nodes group 185 firms that report the same parent
  company into 47 corporate families, and `Vehicle` nodes tie 3,591 orders to their 463 umbrella contracts (IDIQ, BPA). Import checks that every link matches a contract chain (`teaming/import.py`, DERIVE).
- 18 parameterized Cypher templates in [`queries/`](queries/) (who buys, who wins, teaming partners, recompete radar, firms like mine, warm intros, rivals, corporate family, umbrella-contract leads, ...). Run them all with `python queries/run.py`, or one through the CLI: `relate query --database store/teaming.rl --read-only --param state=MN "$(cat queries/t04_teaming_partners.cypher)"`.
- MCP server (`relate serve --mcp stdio --read-only`) so Claude Code and other agents can query the same file, with a one-page
  agent guide ([`docs/AGENT_GUIDE.md`](docs/AGENT_GUIDE.md)) that ships the meaning with the data.
- Vector similarity (`vector.similarity.cosine`) and graph traversal in one query: "firms like mine" ranks lookalike firms by a
  0-1 fingerprint built at query time (NAICS mix, buyer mix, prime share, award size, volume), then follows each lookalike to
  the primes that already sub to it ([`queries/t13_firms_like_mine.cypher`](queries/t13_firms_like_mine.cypher)).
- Full-text indexes (`CREATE FULLTEXT INDEX`, then `SEARCH ... IN (FULLTEXT INDEX ...)` in Cypher) over award, subaward, PSC and NAICS descriptions: "we sell cybersecurity services" finds the matching contracts, then the graph walks to their buyers, winners and the primes that sub that work out (`teaming ask`, templates T11 and T12).
- Transactions for the import (`teaming/import.py`).

## Setup and run
Prerequisites: macOS or Linux, Python 3.9+, Git. No API key and no account are needed for anything in this section.

Time to a first answer, measured on a fresh clone (Dec 1, 2026, macOS on Apple silicon): Relate install 3 s, clone + venv +
`pip install` 6 s to 2 minutes (two runs; it depends on download speed), first `teaming ask` under 1 s, so **1 to 3 minutes**. Docker path: about 35 s to build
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
   git clone https://github.com/jdog21232-tech/relate-teaming-map.git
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

   `teaming ask --list` shows the 25 question shapes it understands; `--explain` prints the Cypher it ran.
   Another one: `teaming ask "Regency Consulting also works as a subcontractor. Under which prime, and for which sub-agency?"`
   New shape, similarity plus connections: `teaming ask "Which primes already subcontract to firms like Regency Consulting?"`
   (lookalike firms ranked by vector similarity, then the primes that sub to them, each with its contract path).

4. Run any Cypher directly against the store:

   ```bash
   relate query --database store/teaming.rl --read-only --mode envelope "MATCH (a:Agency) RETURN a.name LIMIT 5"
   ```

5. Use it from Claude Code over MCP (read-only). The repo ships a project-level [`.mcp.json`](.mcp.json) that runs:

   ```bash
   relate serve --mcp stdio --database store/teaming.rl --read-only
   ```

   Open Claude Code in the repo folder and approve the `teaming-map` server when asked (check with `claude mcp get teaming-map`).
   From any other folder, add it once with an absolute store path:

   ```bash
   claude mcp add teaming-map -- relate serve --database <abs path>/store/teaming.rl --mcp stdio --read-only
   ```

   It exposes `read_cypher` (read-only; writes are refused) and `get_schema`. **Attach [`docs/AGENT_GUIDE.md`](docs/AGENT_GUIDE.md)
   to your first message**: one page with every label, relationship and property (units, meaning), the pitfalls (one firm with
   several UEIs, sub-agency codes vs names, stub awards, subaward reporting lag) and five tested example queries. Try: "Using
   the teaming-map tools, which primes subcontract to Iowa-based firms? Show the contract path." Measured effect of the guide:
   [`eval/agent-guide-results.md`](eval/agent-guide-results.md).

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
- Persistent Relate store: [`store/teaming.rl`](store/teaming.rl) (single file, 17.0 MB, 11,939 nodes, 40,521 relationships).
- Raw downloads go to `data/raw/` and are not committed (rebuild with `teaming/fetch.py`).
- Evaluation questions and results: [`eval/`](eval/).

---

## Data sources
- [USAspending.gov](https://www.usaspending.gov/) public API and bulk downloads (prime awards and subawards). No key or account needed. Data is public U.S. government data. Pulled on Dec 1, 2026. The site's "Contract details" window also reads single contracts live from the same public API
  (no key) when a visitor clicks it.
- No other third-party data.

## AI tools used
Most of the code in this repository was written with AI. The tool was Claude Code, using Claude Opus 5.5 (`claude-opus-5-5`), as recorded session by session in [`notes/ai-use.md`](notes/ai-use.md). That log also covers the docs and the evaluation set. Relate's Claude Code skill (`relate skill install --agent claude-code`) supplied CLI, Cypher and Python reference material to the agent.

Every expected answer in the evaluation set is checked against USAspending.gov's live public API by `eval/verify.py` (anyone can re-run it), and against the committed graph by `eval/graph_check.py`.

Reviewed by Grok, December 28, 2026

## Optional LLM (off by default)
Everything above works with no LLM and no key, and the scored eval is the no-LLM path. An optional layer lets a local model
route a question the rules don't recognize: the model only picks one of the question shapes (or writes one read-only Cypher
query); the graph answers and still prints the contract path. Writes are refused twice: a guard rejects any write clause
(`tests/test_llm_guard.py`), and the store is opened read-only.

- Provider: **Ollama** (local, free, no account, no key), the default.
- Model: **`qwen2.5:7b`** (4.7 GB): `ollama pull qwen2.5:7b`, then keep Ollama running (`ollama serve`, or the Ollama app).
- Where a key goes: nowhere for Ollama. Optionally, any OpenAI-compatible endpoint: copy `.env.example` to `.env` and set
  `TEAMING_LLM=openai`, `TEAMING_LLM_BASE_URL`, `TEAMING_LLM_MODEL` and `TEAMING_LLM_API_KEY`. `.env` is gitignored; never commit a real key. Nobody needs to set these.
- Run: `teaming ask --llm "In South Dakota, which company has won the largest number of IT prime contracts since FY2024?"`
  (`--llm`: the model is asked only when no rule matches; `--llm-only`: the model routes every question.)
- Measured, separately from the headline ([`eval/results-llm.md`](eval/results-llm.md)): on the reworded questions, `--llm`
  scores 19/20 (the rules alone: 18/20); `--llm-only` scores 14/20 with this 7B model, about 3 s per question. So the default keeps the rules first.
- No-cost local option: this is it. A first call takes about 45 s while Ollama loads the model.

## Browser view (WebAssembly)
[`web/index.html`](web/index.html) runs Relate's own WebAssembly build (`@relate/relate-wasm` 1.5.0, Apache-2.0, vendored in
`web/vendor/relate-wasm/` with its licence) in the page. Relate's WASM build cannot open a `.rl` file, so
`web/export_slice.py` exports the teaming slice of the store (every prime -> sub chain: 5,594 nodes, 10,000 relationships,
2.0 MB; the page then derives the 813 TEAMED_WITH links and the corporate families with the same Cypher as the import, for
5,779 nodes and 11,468 relationships) and the page loads it into an in-memory Relate database (about 0.5 s), asks "which primes subcontract to firms
based in my state?" in Cypher, and draws the chosen answer's contract path. Under it, "Show the graph of this answer"
runs a second live Cypher query (the full path, the other subawards on the same prime -> sub pair, capped at 40, and both
firms' states) and draws it as an interactive node-link graph: drag, zoom, pan, hover, click a node for its properties,
and expand its neighbours with a one-hop query (`LIMIT 40`, never an unbounded variable-length path). The view is capped
at 150 nodes. The drawing is our own layered SVG layout in `web/graphview.js` (no library): department at the top, the
subawards in a tidy grid, the firm and its state at the bottom, with the camera focused on the answer's path first. The hero map
at the top of the page redraws to the selected answer's real path. A second tab, "The plan"
(`#plan`), explains the problem, the pipeline and the test results. The page has light and dark themes: it follows the
system setting, and the sun/moon button in the top bar overrides it (remembered in this browser). It is laid out for
phones first (390 px). Next to each contract link, a "Contract details" button opens a window that reads that one contract
live from USAspending.gov's public API (`web/details.js`: no key, only when clicked): how it was bought, pricing, place of
work, recent changes and the latest subawards. It is extra context only; every answer, path and network comes from the
Relate graph, and if the API cannot be reached the window shows what the graph holds. Clicking a firm card in the teaming
network (Warm intros, Rivals, Prime's family) opens a window with what the graph holds on that firm (`web/firmpanel.js`):
its prime and sub work in the browser's slice (prime awards with subcontracts), the links that connect it to the selected
subcontractor, its UEI and home city, and a link to its largest award; the public award data has no email, phone or
contact person, so the window says so. No server code, no key; the only
other outside request is the Inter and JetBrains Mono fonts from Google Fonts, with system fallbacks if they don't load.

```bash
python3 -m http.server 8000 -d web
```

Then open http://localhost:8000 (a page opened as a file cannot load the `.wasm`). Headless check: `node web/smoke.mjs` (both tabs' engines, the 23 report questions and every sample question on the page). Tests: `python -m unittest discover tests` (35 tests). Public-tree scan: `python3 scripts/scan_public.py`.

Hosted copy: https://jdog21232-tech.github.io/relate-teaming-map/ (the same `web/` folder, published from the
`gh-pages` branch, which holds an exact copy of `web/` checked with `node web/smoke.mjs` first;
every path in the page is relative, so it works from that sub-path).

## Built in the contest period
This project was started on Dec 1, 2026, after the Nov 11, 2026 start of the Relate by Neo4j Hackathon. No earlier code was reused. Third-party code is vendored only for the browser view: Relate's WebAssembly build (`@relate/relate-wasm` 1.5.0, Apache-2.0) in `web/vendor/relate-wasm/`, with its licence.

Built by JustGreen Technology, Sioux Falls, SD. Relate is a product of Neo4j, Inc. This project is not endorsed by Neo4j.

## License
MIT. See [`LICENSE`](LICENSE).
