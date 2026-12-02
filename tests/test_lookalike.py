"""The "firms like mine" shape: routing, the vector-similarity query, and that it stays equal to queries/t13.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from teaming.ask import LOOKALIKE, Asker  # noqa: E402

Q = "Which primes already subcontract to firms like Regency Consulting?"


class Lookalike(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.asker = Asker(ROOT / "store" / "teaming.rl")

    def test_template_file_matches(self):
        text = (ROOT / "queries" / "t13_firms_like_mine.cypher").read_text()
        body = "\n".join(l for l in text.splitlines() if not l.startswith("//"))
        self.assertEqual(body.strip(), LOOKALIKE.strip())

    def test_routes_and_answers_with_paths(self):
        out = self.asker.ask(Q)
        self.assertEqual(out["intent"], "firms_like_mine")
        self.assertTrue(out["rows"])
        firm_keys = set(out["entities"]["firm"]["keys"])
        for r in out["rows"]:
            sim = float(r["detail"][0].split(":")[1])
            self.assertTrue(0.5 <= sim <= 1.0, r)  # rebounded cosine of non-negative fingerprints
            self.assertEqual(r["path"][-1], r["partner"])  # the path ends at the lookalike sub
            self.assertNotIn("REGENCY", r["answer"].upper())
            self.assertNotIn("REGENCY", r["partner"].upper())  # the firm itself is never its own lookalike
        sims = [float(r["detail"][0].split(":")[1]) for r in out["rows"]]
        self.assertEqual(sims, sorted(sims, reverse=True))
        self.assertTrue(firm_keys)

    def test_other_wordings_do_not_route_here(self):
        out = self.asker.ask("Regency Consulting also works as a subcontractor. Under which prime, and for which sub-agency?")
        self.assertNotEqual(out["intent"], "firms_like_mine")


if __name__ == "__main__":
    unittest.main()
