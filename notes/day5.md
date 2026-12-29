# Day 5 notes: fresh-clone test (run Dec 1 2026, on the development machine)

`git clone` of the local repo into a new temp folder, then the README followed word for word. Same Mac (macOS,
Apple silicon, Python 3.9.6, Docker 29.8); no other machine was available as an SSH connection. pip ran with its cache
off. A machine that never ran the project is still the better test (see `docs/judge-checklist.md`).

## Times
| Step | Result | Time |
|---|---|---|
| 1. Relate installer (run with a throwaway `HOME`, so the shared install was not touched) | v1.5.0, signature + SHA-256 OK | 3 s |
| 2. `git clone` (24 MB) + venv + `pip install -r requirements.txt && pip install .` | OK | about 6 s |
| 3. `teaming ask "<Army / Minnesota question>"` and the Regency question | answers + paths, exit 0 | under 1 s each |
| 4. `relate query ... --mode envelope` | OK | ms |
| 5. `.mcp.json` | `claude mcp get teaming-map`: project server, pending approval (expected) | — |
| 6. `python teaming/fetch.py && python teaming/import.py --force` | all counts and checks OK, 16.3 MB | 8 s (server had the download cached; cold was about 11 min on Day 2) |
| 7. `python eval/verify.py && python eval/run_eval.py` | "all match"; 20/20 vs 4/20, 18/20 vs 3/20; graph answers identical to the committed run | 29 s |
| Docker: `docker compose build --no-cache` + `docker compose up` | answer + paths; `run --rm teaming ask`, `relate query` (11,429 nodes) OK | 34 s (base image already pulled) |

**Time to a first answer: about 1 minute without Docker, 1 to 2 minutes with Docker.**

## What broke, and the fix
1. **`relate: command not found` right after the installer** when `~/.local/bin` is not on PATH (the installer only
   prints a note). README step 1 now has `export PATH="$HOME/.local/bin:$PATH"`. Re-tested in the throwaway HOME: works.
2. The step 3 sample output showed the second answer row as if it were the first. Now labelled "(excerpt)".
3. A fresh Relate install prints a telemetry notice on first use. README now says so and names `relate telemetry off`.
   (The owner's decision on the shared install's telemetry is unchanged; nothing was switched off.)
4. Step 6's "about 12 minutes" is now "1 to 12 minutes": USAspending caches identical download requests.

Nothing else broke: no missing file, no private path, no step that needs a key or an account.

## Re-check after the LLM and WASM work (same day)
A second fresh clone with pip's cache off: Python setup took 132 s (the first run took 6 s; download speed varies), so the
README now says 1 to 3 minutes to a first answer. In that clone: `teaming ask --llm` (rules miss, Ollama picks the shape:
correct), `--llm-only`, `python -m unittest discover tests` OK, `node web/smoke.mjs` OK (5,594 nodes, 10,000 relationships,
0.46 s), and `python3 -m http.server -d web` serves the page, slice, JS and `.wasm` (as `application/wasm`).
