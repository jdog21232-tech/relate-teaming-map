"""The teaming network: derived TEAMED_WITH / Family links, the four network question shapes, and that the
Cypher stays equal in teaming/import.py, web/graph.js and queries/t14-t17.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import importlib.util
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from teaming import ask as A  # noqa: E402

spec = importlib.util.spec_from_file_location("imp", ROOT / "teaming" / "import.py")
IMP = importlib.util.module_from_spec(spec)
spec.loader.exec_module(IMP)


def squash(s):
    return " ".join(s.split())


def body(name):
    text = (ROOT / "queries" / name).read_text()
    return "\n".join(l for l in text.splitlines() if not l.startswith("//")).strip()


class Network(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.asker = A.Asker(ROOT / "store" / "teaming.rl")
        cls.db = cls.asker.db

    def test_derive_cypher_same_in_import_and_browser(self):
        js = (ROOT / "web" / "graph.js").read_text()
        for name, q in IMP.DERIVE.items():
            m = re.search(name + r": `([^`]*)`", js)
            self.assertIsNotNone(m, name)
            self.assertEqual(squash(m.group(1)), squash(q), name)

    def test_templates_match(self):
        for f, q in [("t14_warm_intros.cypher", A.WARM_INTROS), ("t15_intro_path.cypher", A.INTRO_PATH),
                     ("t16_rivals.cypher", A.RIVALS), ("t17_corporate_family.cypher", A.FAMILY)]:
            self.assertEqual(body(f), q.strip(), f)

    def test_teamed_with_matches_contract_chains(self):
        pairs = self.db.execute(
            "MATCH (p:Recipient)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(b:Recipient) "
            "WHERE p <> b RETURN count(DISTINCT [p.key, b.key]) AS c").single()["c"]
        links = self.db.execute("MATCH ()-[t:TEAMED_WITH]->() RETURN count(t) AS c").single()["c"]
        self.assertEqual(pairs, links)

    def test_routing(self):
        cases = {
            "Who can introduce Regency Consulting to new primes?": "warm_intros",
            "Who can introduce Regency Consulting to Booz Allen Hamilton?": "intro_path",
            "Who are Superior Access Solutions' rivals?": "rivals",
            "Which firms compete with Acterra Group for subcontracts?": "rivals",
            "Which companies are in Lockheed Martin's corporate family?": "corporate_family",
        }
        for q, want in cases.items():
            self.assertEqual(self.asker.ask(q)["intent"], want, q)

    def test_answers_have_paths_and_skip_my_own_company(self):
        out = self.asker.ask("Who can introduce Regency Consulting to new primes?")
        self.assertTrue(out["rows"])
        for r in out["rows"]:
            self.assertEqual(len(r["path"]), 4)  # me <- my prime -> peer <- new prime
            self.assertNotIn("REGENCY", r["answer"].upper())
            mine = re.sub(r"[.,]", "", r["path"][1]).upper()
            self.assertNotEqual(re.sub(r"[.,]", "", r["answer"]).upper(), mine)
        path = self.asker.ask("Who can introduce Regency Consulting to Booz Allen Hamilton?")["rows"][0]["path"]
        self.assertTrue(path[0].startswith("REGENCY") and path[-1].startswith("BOOZ ALLEN"))
        fam = self.asker.ask("Which companies are in Lockheed Martin's corporate family?")["rows"]
        self.assertGreaterEqual(len(fam), 5)
        self.assertTrue(all(r["path"][1].startswith("family: ") for r in fam))


if __name__ == "__main__":
    unittest.main()
