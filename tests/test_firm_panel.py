"""The firm info window in the browser's teaming network (web/graph.js FIRM, shown by web/firmpanel.js).
Runs the exact Cypher from graph.js against store/teaming.rl and checks it against the raw contract chains,
so the window's numbers are counts of real records, not derived guesses.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from teaming import ask as A  # noqa: E402

JS = (ROOT / "web" / "graph.js").read_text()


def js_query(name):
    """A Cypher template from graph.js: `export const NAME = `...`` or a FIRM entry `name: `...``."""
    m = re.search(r"export const " + name + r" = `([^`]*)`", JS) or re.search(r"\n  " + name + r": `([^`]*)`", JS)
    assert m, name
    return m.group(1).strip()


class FirmPanel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = A.Asker(ROOT / "store" / "teaming.rl").db
        q = lambda c, p=None: cls.db.execute(c, p or {}).data()  # noqa: E731
        cls.q = staticmethod(q)
        # the busiest subcontractor (most primes), so every list has rows; its first prime
        row = q("MATCH (p:Recipient)-[:TEAMED_WITH]->(s:Recipient) WITH s, count(p) AS n ORDER BY n DESC, s.key LIMIT 1 "
                "RETURN s.key AS k")[0]
        cls.me = row["k"]

    def test_every_firm_query_parses_and_runs(self):
        for name in ["profile", "prime", "hired", "sub", "agencies", "intros", "rivals", "family"]:
            self.q(js_query(name), {"key": self.me, "me": self.me, "prime": self.me})

    def test_intro_partners_match_warm_intros(self):
        intros = self.q(js_query("WARM_INTROS"), {"key": self.me})
        self.assertTrue(intros)
        for r in intros:
            rows = self.q(js_query("intros"), {"key": r["key"], "me": self.me})
            self.assertEqual(len({x["peer_key"] for x in rows}), r["introducers"], r["name"])
            # each peer -> target link equals the raw subawards behind it
            for x in rows:
                raw = self.q("MATCH (:Recipient {key: $t})<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(s:Subaward)"
                             "-[:SUBAWARDED_TO]->(:Recipient {key: $p}) RETURN count(DISTINCT s) AS n", {"t": r["key"], "p": x["peer_key"]})
                self.assertEqual(raw[0]["n"], x["target_peer"])

    def test_rival_shared_primes_match_rivals(self):
        rivals = self.q(js_query("RIVALS"), {"key": self.me})
        self.assertTrue(rivals)
        for r in rivals:
            rows = self.q(js_query("rivals"), {"key": r["key"], "me": self.me})
            self.assertEqual(len(rows), r["shared"], r["name"])

    def test_counts_match_raw_chains(self):
        firms = [r["k"] for r in self.q("MATCH (r:Recipient)<-[:AWARDED_TO]-(:Award) WITH r, count(*) AS n "
                                         "ORDER BY n DESC, r.key LIMIT 3 RETURN r.key AS k")] + [self.me]
        for k in firms:
            p = self.q(js_query("prime"), {"key": k})[0]
            h = self.q(js_query("hired"), {"key": k})[0]
            s = self.q(js_query("sub"), {"key": k})[0]
            raw_p = self.q("MATCH (:Recipient {key: $k})<-[:AWARDED_TO]-(a:Award) RETURN count(a) AS n", {"k": k})[0]["n"]
            raw_h = self.q("MATCH (r:Recipient {key: $k})<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient) "
                           "WHERE b <> r RETURN count(DISTINCT b) AS f, count(DISTINCT s) AS n", {"k": k})[0]
            raw_s = self.q("MATCH (:Recipient {key: $k})<-[:SUBAWARDED_TO]-(s:Subaward) RETURN count(s) AS n", {"k": k})[0]["n"]
            self.assertEqual(p["awards"], raw_p, k)
            self.assertEqual((h["subs"], h["subawards"]), (raw_h["f"], raw_h["n"]), k)
            self.assertEqual(s["subawards"], raw_s, k)

    def test_no_contact_fields_invented(self):
        # the window only reads Recipient properties that exist in the schema; there is no email/phone/contact person
        props = set(re.findall(r"\br\.(\w+)", js_query("profile")))
        self.assertTrue(props <= {"name", "uei", "city", "state", "parent_name", "parent_uei", "small_business", "woman_owned",
                                  "veteran_owned", "sdvosb", "minority_owned", "sba_8a", "hubzone"}, props)
        panel = (ROOT / "web" / "firmpanel.js").read_text()
        self.assertIn("No contact details", panel)
        self.assertNotRegex(panel, r"mailto:|tel:")


if __name__ == "__main__":
    unittest.main()
