# Submission and judge checklist (DRAFT)

Draft by Session C, Dec 1, 2026. Source: https://relate.devpost.com/ and https://relate.devpost.com/rules (read Dec 1, 2026).
Deadline: Fri Dec 11, 2026, 6:00 PM PST (8:00 PM Central). Our target: submit Dec 7.
Tick each box only after checking it on the real repo or Devpost page, not from memory.

## Disqualifiers (must all be true)
- [ ] New project, started on or after Nov 11, 2026 (ours: Dec 1, 2026). Any reused code disclosed in README.
- [ ] Public GitHub repo: https://github.com/jdog21232-tech/relate-teaming-map
- [ ] Repo topic `relate` added (required)
- [ ] Repo topic `relate-neo4j-hackathon` added (recommended)
- [ ] Repo stays public and tagged through Dec 17, 2026
- [ ] Persistent Relate store committed: `store/teaming.rl` (single file), under 100 MB (17.0 MB), opens with `relate`
- [ ] Relate actually runs in the project (not prompt-only)
- [ ] Demo video 1 to 2 minutes, our own work, viewable with no login: https://youtu.be/5iIFcea-0SA (unlisted, 1:43)
- [ ] Core features work with no API key
- [ ] Optional LLM (ships, off by default): README names provider (Ollama, local) + model (qwen2.5:7b) + where a key would go (`.env.example`, none needed); no real key anywhere in Git history; video shows `teaming ask --llm` working; its score stays out of the headline (`eval/results-llm.md`)
- [ ] LLM write guard: `python -m unittest discover tests` passes
- [ ] Browser view: `python3 -m http.server 8000 -d web` then http://localhost:8000 loads Relate WASM and draws a path; `node web/smoke.mjs` passes; vendored Relate WASM keeps its Apache-2.0 `LICENSE`
- [ ] GitHub Pages: source = `gh-pages` branch (an exact copy of `web/`, `node web/smoke.mjs` passes before each update); https://jdog21232-tech.github.io/relate-teaming-map/ loads and draws a path
- [ ] https://jdog21232-tech.github.io/relate-teaming-map/ loads in a private window, shows "5,779 nodes, 11,468 relationships" and draws a 6-box path; `.wasm` served as `application/wasm` (DevTools -> Network). Sub-path tested locally Dec 2 by serving the repo root and opening `/web/`
- [ ] No shared access codes or keys handed to judges
- [ ] AI tools disclosed (Claude Code, and anything in `notes/ai-use.md`)
- [ ] Third-party tools and data disclosed (Relate, USAspending.gov, Python libraries)
- [ ] Branding: Relate name OK; logo/mascot only unmodified; no claim of Neo4j endorsement
- [ ] Team of 1 to 4, every member 18+, one identity each

## README (required template, exact headings)
- [ ] `# Teaming Map` + one-line pitch
- [ ] `## Use case`
- [ ] `## How it uses Relate` with Mode: single file, Why this mode, What the graph models
- [ ] `## Setup and run` (prerequisites, install, commands to a first result)
- [ ] `## Where the data lives` (path to `store/teaming.rl`)
- [ ] Answers "how are you using Relate, and why?"
- [ ] Docker path (if any) plus a no-Docker path
- [ ] Data sources, AI tools used, Optional LLM, License sections present
- [ ] No placeholder left: `grep -nE '<[A-Z][A-Z0-9_]+([ >]|$)' README.md docs/*.md` returns nothing (the old pattern `<[A-Z_]*>` missed placeholders with a digit or a note after the name)

## Repo contents
- [ ] `LICENSE` (MIT)
- [ ] `.env.example` (if the LLM layer ships)
- [ ] `.gitignore` covers `.env`, `.venv/`, `data/raw/`
- [ ] `teaming/schema.md` matches the real graph
- [ ] `eval/` has questions, answers checked by `eval/verify.py` (live API) and `eval/graph_check.py` (store), and results
- [ ] `requirements.txt` (or equivalent) pins versions
- [ ] Secret scan of full history is clean (e.g. `git log -p | grep -iE 'api[_-]?key|sk-'` shows nothing real)

## Fresh-clone test (judge simulation, on a clean machine)
- [ ] Clone into an empty folder on a machine that never ran the project
- [ ] Follow README only, word for word; no fixes from memory
- [ ] First answer with a path in under 10 minutes (actual: 1 to 3 min no-Docker, 1 to 2 min Docker; measured Dec 1 on a fresh clone on the dev Mac, see notes/day5.md. Repeat on a machine that never ran the project)
- [ ] MCP server starts and Claude Code answers at least one question
- [ ] Every README command runs as written; note any fix and update README

## Devpost form
- [ ] Title, tagline, description pasted from `docs/devpost.md`, placeholders filled
- [ ] "Built with" tags filled
- [ ] Repo link and video link work in a private/incognito window
- [ ] Screenshots: `docs/screenshots/web-view.png` (browser view, desktop), `docs/screenshots/web-view-phone.png` (phone width)
- [ ] Gallery: upload the 12 images in `docs/gallery/` (1600x900, in file order) with the captions from `docs/gallery/CAPTIONS.md`
- [ ] README top shows `docs/img/demo.gif` (12.6 s, 0.4 MB) and the "Judge tour (5 minutes)" section; every tour command re-run before submitting and its output still matches
- [ ] `docs/img/graph-model.svg` counts still match the store (11,939 nodes, 40,521 relationships) if the store is rebuilt
- [ ] Devpost "Try it" has the Pages link; MCP evidence linked: `eval/mcp-session.md`
- [ ] Measured result in tagline matches `eval/results.md` exactly
- [ ] Owner reviews and submits (Claude does not submit)

## Judging criteria self-check (100 points)
| Criterion | Pts | Our evidence |
|---|---|---|
| Relate and connected context | 30 | Multi-hop path queries; every answer returns the path; single-file store; MCP |
| Functionality and completeness | 25 | `teaming ask` templates: 25 question shapes and 18 Cypher templates working; eval 20/20 |
| Usefulness | 20 | Named user: small IT firm seeking federal work and teaming partners |
| Documentation and reproducibility | 15 | Required README template; fresh-clone test result |
| Creativity | 10 | Empty lane: no gallery entry covers federal contracting (as of Dec 1) |

## After submitting (buffer Dec 8 to 11)
- [ ] Re-check repo is public and tagged
- [ ] Re-run the fresh-clone test
- [ ] No new features
