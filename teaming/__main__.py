"""Command line: python -m teaming ask "question" [--scope eval|all] [--explain] [--json] [--all]
              python -m teaming report "question" [--format md|json] [--out report.md]"""
import argparse
import json
import sys

from teaming.ask import INTENTS, Asker, render


def main(argv=None):
    ap = argparse.ArgumentParser(prog="teaming")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("ask", help="answer a question from store/teaming.rl, with the contract path")
    a.add_argument("question", nargs="?")
    a.add_argument("--scope", choices=["all", "eval"], default="all",
                   help="eval = IT prime NAICS and the 5 states unless the question names its own")
    a.add_argument("--store", help="path to a .rl store (default store/teaming.rl)")
    a.add_argument("--explain", action="store_true", help="also print entities, parameters and Cypher")
    a.add_argument("--json", action="store_true", help="print the full result as JSON")
    a.add_argument("--all", action="store_true", help="print every answer row")
    a.add_argument("--list", action="store_true", help="list the question shapes it answers")
    a.add_argument("--llm", action="store_true",
                   help="optional: let a local LLM (Ollama by default, see .env.example) pick the question shape; "
                        "when no rule matches; the graph still answers and prints the path")
    a.add_argument("--llm-only", action="store_true", help="optional: let the LLM pick the shape for every question")
    if argv is None:
        argv = sys.argv[1:]
    if argv and argv[0] == "report":
        from teaming.report import main as report_main
        report_main(argv[1:])
        return 0
    sub.add_parser("report", help='cited market-research brief: teaming report "question" [--format md|json] [--out file]')
    args = ap.parse_args(argv)
    if args.list:
        for k, (kind, title, _) in INTENTS.items():
            print(f"{k:<26} {kind:<6} {title}")
        return 0
    if not args.question:
        ap.error("ask needs a question (or --list)")
    asker = Asker(args.store) if args.store else Asker()
    llm = None
    if args.llm or args.llm_only:
        from teaming.llm import LLM
        llm = LLM()
    out = asker.ask(args.question, scope=args.scope, llm=llm, llm_mode="only" if args.llm_only else "fallback")
    if args.json:
        print(json.dumps(out, default=str, indent=2))
    else:
        print(render(out, explain=args.explain, max_rows=10**6 if args.all else 10))
    return 1 if out.get("error") else 0


if __name__ == "__main__":
    sys.exit(main())
