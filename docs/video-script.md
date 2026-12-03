# Demo video script (1:45)

Target length 1:45 (rules allow 1 to 2 minutes).
Upload: YouTube unlisted or similar, viewable with no login. URL: https://youtu.be/5iIFcea-0SA (unlisted, uploaded Dec 3, 2026).
The optional LLM mode ships, so it is shown working (0:45–0:55). Never show a real API key on screen; there is none to show.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Title card "Teaming Map", then USAspending.gov search page with a wall of rows | "A 12-person IT firm in Sioux Falls wants federal work. Where do they even start? The data is public, but the answers cross agencies, awards and subcontracts. A spreadsheet shows one hop at a time." |
| 0:15–0:30 | Terminal: `teaming ask "Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?"` | "Teaming Map puts five states of federal IT contracts into one Relate graph file. Ask: which primes on Army work sub to Minnesota firms." |
| 0:30–0:45 | Output: answer, then the path highlighted line by line: Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> subaward 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC (prime: Lockheed Martin) | "You get the answer and the contract path that proves it: agency, award, prime, subaward, small business. Every step is a real record you can check." |
| 0:45–0:55 | `teaming ask --llm "In South Dakota, which company has won the largest number of IT prime contracts since FY2024?"`; hold on the line "chosen by ollama:qwen2.5:7b" and the path | "Plain English works too. A small model running on this laptop picks the graph question. No key, no cloud, and the answer still comes with its proof." |
| 0:55–1:10 | Claude Code, MCP server connected to `store/teaming.rl` (read-only). Type: "Using the teaming-map tools, which primes subcontract to Iowa-based firms? Show the contract path." Show the Cypher it runs and the path it returns | "Same file through MCP. Claude Code queries the graph read-only and cites the path, not a guess." |
| 1:10–1:25 | Browser: `web/index.html` (Relate WebAssembly). Pick "Minnesota", click a prime → sub row, the contract path draws on the right | "And the same graph runs right in the browser on Relate's WebAssembly build. Pick your state, pick a prime, see the chain." |
| 1:25–1:37 | Slide: "20/20 graph vs 4/20 keyword search" and, under it, "18/20 vs 3/20 on reworded questions" | "We wrote 20 real questions and checked every answer against USAspending.gov. The graph got 20, keyword search got 4. On reworded questions it had never seen: 18 against 3." |
| 1:37–1:45 | `ls -lh store/teaming.rl` (16.3 MB), then repo page with the `relate` topic, URL on screen: https://github.com/jdog21232-tech/relate-teaming-map | "One file. No server. No API key. Clone it and ask your own question. Teaming Map, by JustGreen Technology in Sioux Falls." |

## Before recording
- Start Ollama and run `ollama pull qwen2.5:7b` once; run the `--llm` command once so the model is warm.
- Serve the browser view: `cd web && python3 -m http.server 8000`, then open http://localhost:8000.
- Approve the `teaming-map` MCP server in Claude Code (`claude mcp get teaming-map`).

## Recording notes
- Record at 1920×1080. Terminal font large (at least 18 pt). Keep contrast high.
- Pre-run every command once so output is warm; record the second run.
- Cut dead time; keep each command's output on screen for at least 3 seconds.
- Captions: add burned-in or uploaded captions (helps judges watching muted).
- Check final length: between 1:40 and 1:55.
- Do not imply Neo4j endorses the project. Relate logo only unmodified, if used at all.
