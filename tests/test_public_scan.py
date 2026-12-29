"""The public-repo scan must pass on the current tree and must not print secret values."""
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "scan_public.py"


class PublicScan(unittest.TestCase):
    def test_current_tree_is_clean(self):
        r = subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("public scan: clean", r.stdout)

    def test_findings_do_not_echo_secret_values(self):
        r = subprocess.run(
            [sys.executable, str(SCRIPT), "--root", str(ROOT)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotRegex(r.stdout, r"sk-[A-Za-z0-9_-]{20,}")
        self.assertNotRegex(r.stdout, r"ghp_[A-Za-z0-9_]{20,}")
