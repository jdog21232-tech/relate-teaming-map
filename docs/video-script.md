# Demo video script (DRAFT, 1:45)

Draft by Session C, Dec 1, 2026. Target length 1:45 (rules allow 1 to 2 minutes).
Upload: YouTube unlisted or similar, viewable with no login. URL: <VIDEO_URL>.
Rule: the optional LLM feature must be shown working in the video if it ships. If it ships, fit it into section 3 (see note there).
Replace every <PLACEHOLDER> with real output before recording. Never show a real API key on screen.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Title card "Teaming Map", then USAspending.gov search page with a wall of rows | "A 12-person IT firm in Sioux Falls wants federal work. Where do they even start? The data is public, but the answers cross agencies, awards and subcontracts. A spreadsheet shows one hop at a time." |
| 0:15–0:30 | Terminal: `teaming ask "Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?"` | "Teaming Map puts five states of federal IT contracts into one Relate graph file. Ask: which primes on Army work sub to Minnesota firms." |
| 0:30–0:45 | Output: answer, then the path highlighted line by line: Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> subaward 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC (prime: Lockheed Martin). Then `teaming ask "We sell cybersecurity services in Nebraska. Who buys it?"` result | "You get the answer and the contract path that proves it: agency, award, prime, subaward, small business. Every step is a real record you can check. Second question: we sell cybersecurity in Nebraska, who buys it." |
| 0:45–1:10 | Claude Code, MCP server connected to `store/teaming.rl` (read-only). Type: "Using the teaming-map tools, which primes subcontract to Iowa-based firms? Show the contract path.". Show the Cypher it runs and the path it returns | "Same file, now through MCP. Claude Code queries the graph read-only and cites the path, not a guess." (Optional LLM, if time: 5 s of `teaming ask --llm "In South Dakota, which company has won the largest number of IT prime contracts since FY2024?"`; the line 'chosen by ollama:qwen2.5:7b' shows the local model picked the shape. There is no key to show.) |
| 1:10–1:30 | Slide: bar or two numbers, "20/20 graph vs 4/20 flat search", median times, "every answer checked against USAspending.gov" | "We wrote 20 real questions and checked every answer against USAspending.gov. The graph got 20. Keyword search over the same data got 4." |
| 1:30–1:45 | `ls -lh store/teaming.rl` (16.3 MB), then repo page with `relate` topic, URL on screen: https://github.com/jdog21232-tech/relate-teaming-map | "One file. No server. No API key. Clone it and ask your own question. Teaming Map, by JustGreen Technology in Sioux Falls." |

## Recording notes
- Record at 1920×1080. Terminal font large (at least 18 pt). Dark theme off or on, but keep contrast high.
- Pre-run every command once so output is warm; record the second run.
- Cut dead time; keep each command's output on screen for at least 3 seconds.
- Captions: add burned-in or uploaded captions (helps judges watching muted).
- Check final length: between 1:40 and 1:55.
- Do not imply Neo4j endorses the project. Relate logo only unmodified, if used at all.

## Still needed before recording
Which primes on Army awards subcontracted to Minnesota-based firms, and who was the sub?, We sell cybersecurity services in Nebraska. Who buys it?, Department of Defense -> Department of the Army -> W6QK ACC-ORLANDO -> W900KK24F0705 -> subaward 4104289137 -> SUPERIOR ACCESS SOLUTIONS INC (prime: Lockheed Martin), Using the teaming-map tools, which primes subcontract to Iowa-based firms? Show the contract path., 20, 4, 20, 16.3, https://github.com/jdog21232-tech/relate-teaming-map, <VIDEO_URL>.
