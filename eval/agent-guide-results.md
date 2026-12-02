# Agent guide test: a fresh agent with and without `docs/AGENT_GUIDE.md` (2026-12-02)

Idea from a Neo4j engineer's "night sky" Relate post: ship a one-page guide next to the data, then measure whether a
fresh agent that can only reach the database does better with it. Script: `eval/agent_guide_run.py`. Raw output of every
run (full prompt, full reply, turns, time, cost): `eval/runs/agent-guide/<arm>-<id>.json`.

## Result

**No accuracy difference: 5/6 exact without the guide, 5/6 with it** (partial credit 5.63 vs 5.63). The guide made the
agent faster and cheaper: **15 agent turns vs 33** (`num_turns` in Claude Code's JSON output), 107 s vs 164 s in total, **$0.95 vs $1.68**. One run per question
per arm, so treat the cost and time numbers as one sample, not a benchmark.

| Q | Hops | Without: exact (partial) | With: exact (partial) | Turns without / with | Seconds without / with | Cost without / with |
|---|---|---|---|---|---|---|
| Q07 | 2 | 1 (1.00) | 1 (1.00) | 4 / 2 | 22 / 17 | $0.29 / $0.11 |
| Q13 | 2 | 1 (1.00) | 1 (1.00) | 6 / 2 | 38 / 21 | $0.37 / $0.25 |
| Q14 | 2 | 0 (0.63) | 0 (0.63) | 6 / 2 | 30 / 17 | $0.31 / $0.13 |
| Q15 | 3 | 1 (1.00) | 1 (1.00) | 5 / 2 | 26 / 16 | $0.33 / $0.13 |
| Q18 | 3 | 1 (1.00) | 1 (1.00) | 4 / 3 | 17 / 12 | $0.12 / $0.14 |
| Q19 | 3 | 1 (1.00) | 1 (1.00) | 8 / 4 | 31 / 24 | $0.25 / $0.20 |
| **Total** | | **5/6 (5.63)** | **5/6 (5.63)** | **33 / 15** | **164 / 107** | **$1.68 / $0.95** |

Q14 ("which firms subcontracted under GDIT ... and for which sub-agencies?"): both arms found exactly the 6 expected
firms, but both also put the 7 sub-agencies into `value`, so the strict rule scores 0. That is a fault in our answer-format
instruction (it did not say where sub-agencies go), not in either agent. Scored by hand on the firms alone, both arms are
6/6. Either way, the two arms are equal.

Unlike the post (3/3 with vs 2/3 without, where the agent without the guide invented its own metric), the agent here
did not need the guide to get the right answer: `get_schema` plus the question's wording was enough for these six. What
the guide changed was effort: fewer turns on all 6 questions (Q07, Q13, Q14 and Q15 dropped to 2), and lower cost on 5 of 6 (Q18 cost $0.02 more), so
less time and money. The saved output holds the final replies, not each tool call, so we can't say which exploration
steps were skipped.

## Method

- Questions: 6 of the 20 in `eval/questions.yaml`, three 2-hop (Q07, Q13, Q14) and three 3-hop (Q15, Q18, Q19), picked
  to cover the pitfalls the guide lists (sub-agency codes, a firm with several UEIs, stub awards, sub-only reach).
  Expected answers are the ones `eval/verify.py` checks against USAspending.gov.
- Agent: `claude -p` (Claude Code 2.1.334, default model), one fresh session per run, 12 runs, 4 at a time.
- Isolation: each run starts in a new empty temp folder outside the repo, with `--tools ""` (no file, shell or web
  tools), `--disable-slash-commands` (no skills), `--strict-mcp-config` with a temp MCP config that starts
  `relate serve --mcp stdio --database <absolute path>/store/teaming.rl --read-only`, and
  `--allowedTools "mcp__teaming-map__*"`. The only route to data is `read_cypher` / `get_schema`. The user-level Claude
  Code settings of the machine still load in both arms equally.
- Scoring: `eval/score.py`'s `score()` (exact match and partial credit, names normalized) on the `ANSWER_JSON` line of
  each reply. A reply without that line, or a timeout (900 s), would score 0; none happened.
- Caveats: one run per cell (agents are not deterministic); 6 questions; the guide's author knew which 6 questions would
  be asked (the guide's examples use other states, buyers and firms, and contain no expected answer); both arms get the
  same scope sentence, because the eval questions are defined with that scope (`eval/README.md`).

## Exact prompts

Without the guide (the question text is appended after `Question: `):

```text
Answer this question about U.S. federal contracting data. Use the teaming-map MCP tools (read_cypher, get_schema) to query the graph; it is the only data source.
Default scope unless the question says otherwise: prime award NAICS 541511, 541512 or 541519 ("IT"); place of performance in SD, MN, IA, NE or ND (for a subaward, the subaward's own place of performance); actions dated FY2024-FY2026.
End your reply with one line: ANSWER_JSON: {"value": [...], "pairs": [[..., ...], ...]}
"value" is the list of names that answer the question (firms, sub-agencies, departments or 2-letter states; if the question asks for one prime and one sub-agency, give exactly [prime, sub-agency]). Include "pairs" as [prime, subcontractor] pairs only when the question asks who the subcontractor was or to whom.

Question: <question from eval/questions.yaml>
```

With the guide: the same text, then

```text
Here is the agent guide for this database:

<guide>
<the full text of docs/AGENT_GUIDE.md as committed with this file>
</guide>

Question: <question>
```

Each saved run in `eval/runs/agent-guide/` holds its full prompt as sent.

Re-run: `python eval/agent_guide_run.py` (12 runs, about $2.60 at today's prices; needs Claude Code signed in), or
`python eval/agent_guide_run.py --score` to re-score the saved replies.
