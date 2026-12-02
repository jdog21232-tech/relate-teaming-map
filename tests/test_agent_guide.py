"""Every ```cypher block in docs/AGENT_GUIDE.md must run read-only against store/teaming.rl, return rows, and be quick.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import re
import time
import unittest
from pathlib import Path

import relate

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "AGENT_GUIDE.md"


class AgentGuide(unittest.TestCase):
    def test_every_example_runs(self):
        blocks = re.findall(r"```cypher\n(.*?)```", GUIDE.read_text(), re.S)
        self.assertEqual(len(blocks), 5)
        db = relate.connect(str(ROOT / "store" / "teaming.rl"), read_only=True)
        for i, cypher in enumerate(blocks, 1):
            t0 = time.perf_counter()
            rows = db.execute(cypher).data()
            ms = (time.perf_counter() - t0) * 1000
            self.assertTrue(rows, f"example {i} returned no rows")
            self.assertLess(ms, 5000, f"example {i} took {ms:.0f} ms")

    def test_about_one_page(self):
        self.assertLess(len(GUIDE.read_text().split()), 1500)


if __name__ == "__main__":
    unittest.main()
