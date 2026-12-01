# Demo video script (DRAFT, 1:45)

Draft by Session C, Dec 1, 2026. Target length 1:45 (rules allow 1 to 2 minutes).
Upload: YouTube unlisted or similar, viewable with no login. URL: <VIDEO_URL>.
Rule: the optional LLM feature must be shown working in the video if it ships. If it ships, fit it into section 3 (see note there).
Replace every <PLACEHOLDER> with real output before recording. Never show a real API key on screen.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Title card "Teaming Map", then USAspending.gov search page with a wall of rows | "A 12-person IT firm in Sioux Falls wants federal work. Where do they even start? The data is public, but the answers cross agencies, awards and subcontracts. A spreadsheet shows one hop at a time." |
| 0:15–0:30 | Terminal: `teaming ask "<EXAMPLE_QUESTION_1>"` | "Teaming Map puts five states of federal IT contracts into one Relate graph file. Ask: <EXAMPLE_QUESTION_1, spoken short>." |
| 0:30–0:45 | Output: answer, then the path highlighted line by line: <EXAMPLE_PATH_OUTPUT>. Then `teaming ask "<EXAMPLE_QUESTION_2>"` result | "You get the answer and the contract path that proves it: agency, award, prime, subaward, small business. Every step is a real record you can check. Second question: <EXAMPLE_QUESTION_2, short>." |
| 0:45–1:10 | Claude Code, MCP server connected to `store/teaming.rl` (read-only). Type: "<MCP_QUESTION>". Show the Cypher it runs and the path it returns | "Same file, now through MCP. Claude Code queries the graph read-only and cites the path, not a guess." (If the optional LLM layer ships: replace or add 5 s showing `<LLM_COMMAND>` turning plain English into Cypher, key loaded from `.env`, never on screen.) |
| 1:10–1:30 | Slide: bar or two numbers, "<GRAPH_SCORE>/<EVAL_N> graph vs <FLAT_SCORE>/<EVAL_N> flat search", median times, "every answer checked against USAspending.gov" | "We wrote <EVAL_N> real questions and checked every answer against USAspending.gov. The graph got <GRAPH_SCORE>. Keyword search over the same data got <FLAT_SCORE>." |
| 1:30–1:45 | `ls -lh store/teaming.rl` (<STORE_SIZE_MB> MB), then repo page with `relate` topic, URL on screen: <REPO_URL> | "One file. No server. No API key. Clone it and ask your own question. Teaming Map, by JustGreen Technology in Sioux Falls." |

## Recording notes
- Record at 1920×1080. Terminal font large (at least 18 pt). Dark theme off or on, but keep contrast high.
- Pre-run every command once so output is warm; record the second run.
- Cut dead time; keep each command's output on screen for at least 3 seconds.
- Captions: add burned-in or uploaded captions (helps judges watching muted).
- Check final length: between 1:40 and 1:55.
- Do not imply Neo4j endorses the project. Relate logo only unmodified, if used at all.

## Still needed before recording
<EXAMPLE_QUESTION_1>, <EXAMPLE_QUESTION_2>, <EXAMPLE_PATH_OUTPUT>, <MCP_QUESTION>, <GRAPH_SCORE>, <FLAT_SCORE>, <EVAL_N>, <STORE_SIZE_MB>, <REPO_URL>, <VIDEO_URL>, and <LLM_COMMAND> if the LLM layer ships.
