#!/usr/bin/env python3
"""Run the Cypher query templates in queries/ against store/teaming.rl (read-only).

Each template is a .cypher file. Header lines `// param: name = <JSON>` give each parameter and its default.
Override defaults on the command line as name=value (value parsed as JSON when it can be).

Usage:
    python queries/run.py                      # run every template with its defaults, print a summary
    python queries/run.py t04 state=IA         # run one template, print all rows
    python queries/run.py --check              # exit 1 if any template fails or returns no rows
The same files run in the Relate CLI, for example:
    relate query --database store/teaming.rl --read-only --param state=MN "$(cat queries/t04_teaming_partners.cypher)"
"""
import json
import sys
import time
from pathlib import Path

import relate

HERE = Path(__file__).parent
STORE = HERE.parent / "store" / "teaming.rl"


def load(path):
    text = path.read_text()
    title = text.splitlines()[0].lstrip("/ ").strip()
    params = {}
    for line in text.splitlines():
        if line.startswith("// param:"):
            name, _, val = line[len("// param:"):].partition("=")
            params[name.strip()] = json.loads(val.strip())
    return title, params, text


def value(v):
    try:
        return json.loads(v)
    except ValueError:
        return v


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    picks = [a for a in args if "=" not in a]
    overrides = {k: value(v) for k, v in (a.split("=", 1) for a in args if "=" in a)}
    files = sorted(p for p in HERE.glob("t*.cypher") if not picks or any(p.name.startswith(x) for x in picks))
    db = relate.connect(str(STORE), read_only=True)
    bad = 0
    for path in files:
        title, params, cypher = load(path)
        params.update({k: v for k, v in overrides.items() if k in params})
        t0 = time.perf_counter()
        try:
            rows = db.execute(cypher, params).data()
            err = None
        except Exception as e:  # report and keep going
            rows, err = [], e
        ms = (time.perf_counter() - t0) * 1000
        ok = err is None and len(rows) > 0
        bad += not ok
        print(f"{'OK  ' if ok else 'FAIL'} {path.name:<32} {len(rows):>3} rows {ms:7.1f} ms  {title}")
        print(f"     params {json.dumps(params)}")
        if err:
            print(f"     error: {err}")
        for r in rows if picks else rows[:1]:
            print("     " + json.dumps(r, default=str))
    db.close()
    if "--check" in sys.argv:
        sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
