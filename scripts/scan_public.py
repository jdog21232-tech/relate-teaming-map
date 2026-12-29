#!/usr/bin/env python3
"""Fail if the public tree contains secrets, local paths, private hosts, or personal contact data.

Used by .github/workflows/public-scan.yml on pushes and pull requests.
Prints file, line and finding kind only. Never prints secret values.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SKIP_DIRS = {".git", ".venv", "__pycache__", "node_modules", ".mypy_cache", "build"}
SKIP_SUFFIXES = {".png", ".gif", ".jpg", ".jpeg", ".webp", ".ico", ".woff", ".woff2"}
BINARY_SUFFIXES = {".wasm", ".rl"}

# Intentional public content. Keep this list narrow.
ALLOWLIST = (
    # Vendored Relate WASM was built on a public CI runner; cargo registry paths only.
    {
        "path": "web/vendor/relate-wasm/relate_bg.wasm",
        "kind": "home_path",
        "contains": "/home/" + "runner/.cargo/",
    },
    # Placeholder, not a real key.
    {
        "path": ".env.example",
        "kind": "secret_assign",
        "contains": "put-your-own-key-here-and-never-commit-it",
    },
    # Evaluation evidence: a recorded MCP session, not a private chat dump.
    {
        "path": "eval/mcp-session.md",
        "kind": "transcript_file",
        "contains": "eval/mcp-session.md",
    },
)

# Public USAspending award text can include contracting-officer .gov addresses and phones.
PUBLIC_DATA_FILES = {
    "web/data/market.json",
    "web/data/slice.json",
    "store/teaming.rl",
}

PATTERNS = (
    ("home_path", re.compile(r"/Users/[A-Za-z0-9._-]+")),
    ("home_path", re.compile(r"/home/[A-Za-z0-9._-]+")),
    ("home_path", re.compile(r"/Volumes/[A-Za-z0-9._-]+")),
    ("home_path", re.compile(r"[A-Za-z]:\\Users\\[A-Za-z0-9._-]+")),
    ("home_path", re.compile(r"[A-Za-z]:/Users/[A-Za-z0-9._-]+")),
    ("hostname", re.compile(
        r"(?i)\b(?:[a-z0-9-]+\.)+(?:local|lan|internal|corp)\b(?!/)"
        r"|\b[a-z0-9.-]+\.ts\.net\b"
    )),
    ("cgnat_ip", re.compile(r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
    ("private_ip", re.compile(
        r"\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}"
        r"|192\.168\.\d{1,3}\.\d{1,3}"
        r"|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b"
    )),
    ("private_key", re.compile(r"-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----")),
    ("github_token", re.compile(r"\b(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]{20,}")),
    ("aws_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("api_key", re.compile(r"\b(?:sk-ant-|sk-proj-|sk-)[A-Za-z0-9_-]{20,}")),
    ("secret_assign", re.compile(
        r"(?i)(?:api[_-]?key|secret|password|token|passwd)\s*[:=]\s*['\"]?[A-Za-z0-9_\-]{12,}"
    )),
    ("personal_email", re.compile(
        r"(?i)\b[A-Z0-9._%+-]+@(?:gmail|googlemail|yahoo|icloud|me|hotmail|outlook|live|proton|protonmail)\.[A-Z.]{2,}\b"
    )),
    ("internal_note", re.compile(
        r"(?i)\b(?:internal[-_ ]only|do[-_ ]not[-_ ]publish|private[-_ ]notes?)\b"
    )),
)

INTERNAL_NOTE_PATH = re.compile(r"(?i)(^|/)(planning|private|internal)(/|$)")
INTERNAL_NOTE_NAME = re.compile(r"(?i)^(private|internal)([-_.].+)?$")

TRANSCRIPT_NAME = re.compile(r"(?i)(chat[-_]?log|conversation|transcript)")
SECRET_KINDS = {
    "private_key", "github_token", "aws_key", "slack_token", "api_key", "secret_assign",
}


def relpath(path: Path, root: Path) -> str:
    return path.resolve().relative_to(root).as_posix()


def allowed(path: str, kind: str, text: str) -> bool:
    for rule in ALLOWLIST:
        if rule["path"] == path and rule["kind"] == kind and rule["contains"] in text:
            return True
    if path in PUBLIC_DATA_FILES and kind in {"gov_email", "phone"}:
        return True
    return False


def iter_files(root: Path):
    git_dir = root / ".git"
    if git_dir.exists():
        import subprocess
        listed = subprocess.check_output(
            ["git", "-C", str(root), "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
        )
        for raw in listed.split(b"\0"):
            if raw:
                yield root / raw.decode()
        return
    import os
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            yield Path(dirpath) / name


def scan_file(path: Path, root: Path) -> list[tuple[str, int, str]]:
    rel = relpath(path, root)
    findings: list[tuple[str, int, str]] = []
    if path.suffix.lower() in SKIP_SUFFIXES:
        return findings
    if TRANSCRIPT_NAME.search(path.name) and not allowed(rel, "transcript_file", rel):
        findings.append((rel, 0, "transcript_file"))
    if INTERNAL_NOTE_PATH.search(rel) or INTERNAL_NOTE_NAME.search(path.stem):
        findings.append((rel, 0, "internal_note"))
    try:
        data = path.read_bytes()
    except OSError:
        return findings
    binary = path.suffix.lower() in BINARY_SUFFIXES or b"\x00" in data[:4096]
    if binary:
        text = data.decode("latin-1", errors="ignore")
    else:
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = data.decode("latin-1", errors="ignore")

    gov_email = re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.gov\b")
    phone = re.compile(r"\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b")

    lines = text.splitlines() or [text]
    for i, line in enumerate(lines, 1):
        for kind, cre in PATTERNS:
            if cre.search(line) and not allowed(rel, kind, line):
                findings.append((rel, i, kind))
        if binary:
            continue
        if gov_email.search(line) and not allowed(rel, "gov_email", line) and rel not in PUBLIC_DATA_FILES:
            # .gov addresses outside the public award extracts are unexpected in this repo.
            findings.append((rel, i, "gov_email"))
        if phone.search(line) and rel not in PUBLIC_DATA_FILES:
            findings.append((rel, i, "phone"))
    return findings


def scan_tree(root: Path) -> list[tuple[str, int, str]]:
    findings: list[tuple[str, int, str]] = []
    for path in iter_files(root):
        if not path.is_file():
            continue
        findings.extend(scan_file(path, root))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=str(ROOT), help="repository root to scan")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    findings = scan_tree(root)
    if not findings:
        print("public scan: clean")
        return 0
    print(f"public scan: {len(findings)} finding(s)")
    for path, line, kind in findings:
        loc = f"{path}:{line}" if line else path
        print(f"  {loc}: {kind}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
