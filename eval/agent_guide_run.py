#!/usr/bin/env python3
"""Does docs/AGENT_GUIDE.md help a fresh agent? A with/without test like the one in the Neo4j "night sky" post.

For each question id, run a fresh, non-interactive Claude Code (`claude -p`, default model) twice: once with only the
question, once with the guide's text pasted above the question. Each run starts in an empty temp folder outside the
repo, has no built-in tools (`--tools ""`), no skills or slash commands, and exactly one MCP server: this store,
read-only, through a temp MCP config with an absolute store path. So the only way to the data is `read_cypher` /
`get_schema`, and the only extra knowledge is the guide.

Usage:  python eval/agent_guide_run.py            # run all, then score
        python eval/agent_guide_run.py --score    # only score the saved runs
Raw output: eval/runs/agent-guide/<arm>-<id>.json. Scoring: eval/score.py rules (exact match + partial credit).
Results write-up: eval/agent-guide-results.md (by hand from this script's printout).
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "eval" / "runs" / "agent-guide"
IDS = ["Q07", "Q13", "Q14", "Q15", "Q18", "Q19"]  # three 2-hop, three 3-hop
ARMS = ["without", "with"]
TIMEOUT_S = 900  # relate serve has no statement timeout; a runaway query is cut here and scored as no answer

PREAMBLE = """Answer this question about U.S. federal contracting data. Use the teaming-map MCP tools (read_cypher, \
get_schema) to query the graph; it is the only data source.
Default scope unless the question says otherwise: prime award NAICS 541511, 541512 or 541519 ("IT"); place of \
performance in SD, MN, IA, NE or ND (for a subaward, the subaward's own place of performance); actions dated FY2024-FY2026.
End your reply with one line: ANSWER_JSON: {"value": [...], "pairs": [[..., ...], ...]}
"value" is the list of names that answer the question (firms, sub-agencies, departments or 2-letter states; if the \
question asks for one prime and one sub-agency, give exactly [prime, sub-agency]). Include "pairs" as [prime, \
subcontractor] pairs only when the question asks who the subcontractor was or to whom.
"""


def prompt(question, arm):
    guide = (ROOT / "docs" / "AGENT_GUIDE.md").read_text()
    head = PREAMBLE if arm == "without" else (
        PREAMBLE + "\nHere is the agent guide for this database:\n\n<guide>\n" + guide + "</guide>\n")
    return head + "\nQuestion: " + question


def run_one(arm, q, tmp_root):
    work = Path(tempfile.mkdtemp(dir=tmp_root))  # empty folder, outside the repo
    cfg = work.parent / f"mcp-{arm}-{q['id']}.json"
    relate_bin = shutil.which("relate") or "relate"
    cfg.write_text(json.dumps({"mcpServers": {"teaming-map": {
        "command": relate_bin,
        "args": ["serve", "--mcp", "stdio", "--database", str(ROOT / "store" / "teaming.rl"), "--read-only"]}}}))
    p = prompt(q["question"], arm)
    cmd = ["claude", "-p", p, "--output-format", "json", "--mcp-config", str(cfg), "--strict-mcp-config",
           "--allowedTools", "mcp__teaming-map__*", "--tools", "", "--disable-slash-commands"]
    try:
        r = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=TIMEOUT_S, stdin=subprocess.DEVNULL)
        raw = json.loads(r.stdout) if r.stdout.strip().startswith("{") else {"stdout": r.stdout, "stderr": r.stderr[-2000:]}
    except subprocess.TimeoutExpired:
        raw = {"error": f"timeout after {TIMEOUT_S} s"}
    keep = {k: raw.get(k) for k in ("result", "num_turns", "duration_ms", "total_cost_usd", "is_error", "error",
                                     "stdout", "stderr") if k in raw}
    text = json.dumps({"id": q["id"], "arm": arm, "prompt": p, **keep}, indent=2)
    for secret in (str(Path.home()), str(tmp_root)):  # public repo: no local paths in saved output
        text = text.replace(secret, "<local>")
    (OUT / f"{arm}-{q['id']}.json").write_text(text + "\n")
    return arm, q["id"], keep.get("duration_ms"), keep.get("total_cost_usd")


def parse_answer(result):
    m = re.findall(r"ANSWER_JSON:\s*(\{.*\})", result or "")
    if not m:
        return None
    try:
        return json.loads(m[-1])
    except ValueError:
        return None


def score_all(qs):
    sys.path.insert(0, str(ROOT / "eval"))
    from score import score
    table = {}
    for arm in ARMS:
        for q in qs:
            f = OUT / f"{arm}-{q['id']}.json"
            if not f.exists():
                continue
            run = json.loads(f.read_text())
            ans = parse_answer(run.get("result"))
            ex, part = score(q, ans if ans is not None else None) if ans is not None else (0, 0.0)
            table[(arm, q["id"])] = (ex, part, run.get("num_turns"), run.get("duration_ms"), run.get("total_cost_usd"), ans)
    for arm in ARMS:
        rows = [table[(arm, q["id"])] for q in qs if (arm, q["id"]) in table]
        print(f"{arm:8} exact {sum(r[0] for r in rows)}/{len(rows)}  partial {sum(r[1] for r in rows):.2f}  "
              f"cost ${sum(r[4] or 0 for r in rows):.2f}")
    for q in qs:
        for arm in ARMS:
            if (arm, q["id"]) in table:
                ex, part, turns, ms, cost, ans = table[(arm, q["id"])]
                print(f"{q['id']} h{q['hops']} {arm:8} exact={ex} partial={part:.2f} turns={turns} "
                      f"s={(ms or 0) / 1000:.0f} ${cost or 0:.2f} {json.dumps(ans)[:160]}")
    return table


def main():
    qs = [q for q in yaml.safe_load((ROOT / "eval" / "questions.yaml").read_text())["questions"] if q["id"] in IDS]
    if "--score" not in sys.argv:
        OUT.mkdir(parents=True, exist_ok=True)
        tmp_root = Path(tempfile.mkdtemp(prefix="agent-guide-"))
        jobs = [(arm, q) for q in qs for arm in ARMS]
        with ThreadPoolExecutor(max_workers=4) as ex:
            for arm, qid, ms, cost in ex.map(lambda j: run_one(j[0], j[1], tmp_root), jobs):
                print(f"done {arm} {qid} {(ms or 0) / 1000:.0f} s ${cost or 0:.2f}", flush=True)
    score_all(qs)


if __name__ == "__main__":
    main()
