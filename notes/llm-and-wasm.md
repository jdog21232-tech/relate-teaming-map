# Optional LLM layer and WebAssembly browser view (Dec 1 2026)

The owner asked for both. The rules stayed the same: $0, no account or key needed, nothing pushed.

## Optional LLM (`teaming/llm.py`, `teaming ask --llm`)
- Off by default. `teaming ask`, the templates and MCP work with no LLM, and the headline eval is the no-LLM path.
- Default provider: local **Ollama** with **qwen2.5:7b** (already on this Mac; Apache-2.0 per `ollama show --license`).
  An OpenAI-compatible endpoint is only an option in `.env.example`; nothing calls a hosted service unless someone
  sets those variables. Standard library HTTP only (urllib), no SDK.
- The model never answers. It returns JSON naming one of the 19 question shapes plus the names it saw (states,
  buyer, firm, NAICS, set-aside, "what I sell" words). Each name is resolved against the graph's own names, or dropped;
  entities the rules already found are kept. Only if no shape fits may it return one Cypher query that must
  RETURN `answer` and `path`; an answer with no path is flagged "unproven".
- Write guard, two locks: `read_only_guard()` strips strings and comments, then refuses CREATE, MERGE, DELETE,
  DETACH, SET, REMOVE, DROP, LOAD CSV, FOREACH, IN TRANSACTIONS, USE, CALL db./dbms./apoc./gds. and multiple
  statements; and the store connection is read-only. `python -m unittest discover tests`: 3 tests pass
  (4 reads allowed, 14 writes refused, a write on the read-only connection raises and leaves no node).
- Modes: `--llm` = **fallback** (the model is asked only when no rule matches) and `--llm-only` (the model routes
  every question). The fallback mode was made the default **after** the first `--llm-only` run showed the 7B model
  routing worse than the rules.

### LLM path score (`eval/results-llm.md`, never in the headline)
| Mode | Paraphrase set | Original wording | Median per question |
|---|---|---|---|
| `--llm-only` | 14/20 | 15/20 (14/20 on an earlier identical run: not fully deterministic at temperature 0) | about 3.1 s |
| `--llm` (fallback) | 19/20 | 20/20 | 55 ms (the model runs only for Q01 on paraphrases) |
| No-LLM rules, for comparison | 18/20 | 20/20 | 55 ms |
The 7B model mostly confuses neighbouring shapes, for example routing "which primes subcontracted work ... and to whom"
to the "firms based in a state" shape when no home state is named. A first call takes about 45 s while Ollama loads
the model; later calls take about 3 s.

## WebAssembly browser view (`web/`)
- Checked first: `@relate/relate-wasm` **1.5.0 is published on npm**, licence **Apache-2.0** (redistribution allowed
  with the licence). The tarball was fetched with `npm pack` (no install scripts run) and its sha512 and sha1 match the
  registry. Vendored in `web/vendor/relate-wasm/` (7.3 MB `.wasm`) with Relate's Apache-2.0 `LICENSE` (copied from the
  official `relate-db` 1.5.0 wheel, the same project licence). No CDN.
- Limit found: the WASM build runs `:memory:` (or OPFS in a worker) and **cannot open a `.rl` file**. So
  `web/export_slice.py` exports the teaming slice of `store/teaming.rl` with the schema's own labels and relationship
  names: 5,594 nodes and 10,000 relationships (every prime -> sub chain plus firms' home states; the total of exactly
  10,000 is a coincidence, each type was checked against the store), 1.4 MB JSON. Re-run it after a rebuild.
- `web/graph.js` loads the slice with Relate's own Cypher (`UNWIND $rows ... CREATE`, then `MATCH ... CREATE` for
  relationships) and runs the questions in Cypher in the browser. Nothing is computed outside Relate.
- `web/index.html`: pick a state (and optionally a department); the page lists prime -> local subcontractor pairs and
  draws the chosen answer's 5-relationship contract path (Department -> Sub-agency -> Office -> Prime award ->
  Subaward -> Subcontractor) with a USAspending link and the Cypher it ran. Plain HTML/CSS/JS, no build step; light
  and dark themes, 48 px controls, reduced-motion respected. Design per the owner's design-master skill (diagram-design
  rules: one accent on the focal node, 1 px hairlines, no shadows).
- Verified: `node web/smoke.mjs` loads 5,594 / 10,000 in about 0.45 s, 25 MN answers in 35 ms, a 5-hop path. In the
  in-app browser over `python3 -m http.server`: load 0.56 s, queries 12–20 ms, state and department changes and row
  clicks redraw the path, no console errors, no horizontal scroll at 375 px, checked at 1400 px in light and dark.
  One fix after looking: a side-by-side chain was too narrow on desktop (words broke mid-word), so the chain is
  vertical at every width.
