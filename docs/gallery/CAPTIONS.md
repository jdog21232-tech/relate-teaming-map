# Devpost gallery: images and captions

Twelve 1600x900 images, rendered Dec 2 to 3, 2026 from real output of `teaming ask`, the browser view, a real Claude Code MCP
session (`eval/mcp-session.md`), `eval/results.md` and live counts from `store/teaming.rl`. Upload in this order; paste the
caption under each.

| # | File | Caption |
|---|---|---|
| 1 | `01-path-answer.png` | Lockheed Martin → Superior Access Solutions: 63 subawards on Army work, found in one 5-hop question with the contract path printed under it. |
| 2 | `02-contract-chain.png` | One answer, six real records: Department of Defense → Army → W6QK ACC-ORLANDO → award W900KK24F0705 ($9.4M) → subaward → a Lakeville, MN sub. |
| 3 | `03-browser-view.png` | The live graph behind one answer (Lockheed Martin -> a Minnesota sub), queried from Relate's WebAssembly build in about 9 ms: the contract path in gold running top to bottom, the pair's other subawards in a grid, and the clicked award on the right with live counts from a second query, its record (work, dates, NAICS), a one-click link to the contract on USAspending.gov and a Contract details window read live from USAspending's public API. Organize and Reset buttons tidy the view after you expand nodes. No server, no install: jdog21232-tech.github.io/relate-teaming-map |
| 4 | `04-claude-code-mcp.png` | Claude Code over the read-only MCP server: 4 read-only MCP calls (3 Cypher), 0 writes, and Booz Allen's $10.7M in subawards to 6 Iowa firms, with award IDs. |
| 5 | `05-firms-like-mine.png` | "Firms like Regency Consulting": vector similarity finds a 0.99 lookalike, then the graph shows the 5 primes already subbing to it. |
| 6 | `06-what-i-sell.png` | "We sell cybersecurity": full-text search plus traversal finds SAIC with 26 subawards on matching work (Aviture, Shyft Solutions, McCallie), each with its path. |
| 7 | `07-optional-llm.png` | Optional local LLM (Ollama, no key) only routes the question; the graph answers: Sterling Computers, 407 prime awards, with the path. |
| 8 | `08-eval-results.png` | Checked against USAspending.gov's live API: 20/20 for the graph vs 4/20 for keyword search (18/20 vs 3/20 on reworded questions). |
| 9 | `09-graph-model.png` | The whole graph in one 17.0 MB Relate file: 11,939 nodes and 40,521 relationships across 12 labels and 12 relationship types, including the derived teaming network (TEAMED_WITH), corporate families (IN_FAMILY) and umbrella contracts (UNDER -> Vehicle). |
| 10 | `10-cant-answer.png` | It says when it can't answer: a spending forecast gets "no question shape matched" and a too-narrow search gets "no matching records" (22 ms), never a guess. |
| 11 | `11-teaming-network.png` | The teaming network: 813 TEAMED_WITH links derived live in the browser from the contract chains. Warm intros show 8 primes a Minnesota engineering firm has never worked for, each card naming the partner to ask for an introduction; Rivals (8), Prime's family (2) and Same umbrella (other orders under the prime's IDIQ or BPA) sit one tab away. |
| 12 | `12-teaming-network-panel.png` | Click any firm in the teaming network for its details, all from the graph in about 5 ms: Noblis MSD, a prime a Minnesota engineering firm has never subbed for, with its 13 prime awards that reported subcontracts ($31.4M), the 2 partners who sub for both Noblis and the firm's own prime (subawards and dollars on each link), its UEI and home city, and a link to its largest award on USAspending.gov. The public award data has no email, phone or contact person, and the window says so. |

Animated: `docs/img/demo.gif` (12.6 s, 960 px, from the demo video's contract-path scene).
