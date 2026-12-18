"""`teaming report` (teaming/report.py) and the browser's Market research tab (web/research.js).

Checks: the question parser on tests/report_cases.json; every report figure against an independent count of raw
records; every citation points at a real matching award; the Cypher shipped in web/data/market.json is the Cypher
in report.py; and, when Node is installed, that the browser engine returns the same filters, rows and Markdown.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import importlib.util
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from teaming import report as R  # noqa: E402
from teaming.llm import read_only_guard, validate_filters  # noqa: E402

CASES = json.loads((ROOT / "tests" / "report_cases.json").read_text())
MARKET = ROOT / "web" / "data" / "market.json"


def squash(s):
    return " ".join(s.split())


def check_case(test, case, parsed):
    if "error" in case:
        test.assertIsNotNone(parsed["error"], case["q"])
        test.assertEqual(parsed["error"]["kind"], case["error"], case["q"])
        return
    test.assertIsNone(parsed["error"], case["q"])
    got = dict(parsed["filters"])
    want = dict(case["filters"])
    if want.get("firm") == ["*"]:
        test.assertTrue(got.pop("firm", None), case["q"])
        want.pop("firm")
    test.assertEqual(got, want, case["q"])
    test.assertEqual(parsed["focus"], case["focus"], case["q"])
    test.assertEqual(parsed["mode"], case["mode"], case["q"])


class Report(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rep = R.Reporter(ROOT / "store" / "teaming.rl")
        cls.q = cls.rep.q

    def test_parser_cases(self):
        for c in CASES:
            check_case(self, c, R.parse(c["q"], self.rep.names))

    def test_all_report_cypher_is_read_only(self):
        for name, c in {**R.SECTIONS, **R.FIRM, "matched": R.MATCHED, "sources": R.SOURCES}.items():
            read_only_guard(c)

    def test_figures_match_raw_counts(self):
        """SD cybersecurity: the summary equals an independent count written without the report's Cypher."""
        r = self.rep.report("Who buys cybersecurity in South Dakota?")
        s = r["sections"]["summary"][0]
        raw = self.q("MATCH (n:NAICS)<-[:CLASSIFIED_AS]-(a:Award)-[:PERFORMED_IN]->(c:Place)-[:PART_OF]->(:Place {key:'SD'}) "
                     "WHERE n.code IN ['541512','541519'] AND a.stub = false "
                     "RETURN count(DISTINCT a) AS n, sum(a.obligated) AS d", {})[0]
        self.assertEqual(s["awards"], raw["n"])
        self.assertTrue(math.isclose(s["dollars"], raw["d"], rel_tol=1e-9))
        # set-aside groups partition the awards (no LIMIT on that section)
        self.assertEqual(sum(x["awards"] for x in r["sections"]["set_asides"]), s["awards"])
        self.assertTrue(math.isclose(sum(x["dollars"] for x in r["sections"]["set_asides"]), s["dollars"], rel_tol=1e-9))
        # the top buyer's figures, recounted by its sub-agency code
        b = r["sections"]["buyers"][0]
        raw_b = self.q("MATCH (n:NAICS)<-[:CLASSIFIED_AS]-(a:Award)-[:PERFORMED_IN]->(:Place)-[:PART_OF]->(:Place {key:'SD'}) "
                       "WHERE n.code IN ['541512','541519'] AND a.stub = false "
                       "AND EXISTS { (a)-[:AWARDED_BY]->()-[:PART_OF*0..1]->(:SubAgency {code:$c}) } "
                       "RETURN count(a) AS n, sum(a.obligated) AS d", {"c": b["code"]})[0]
        self.assertEqual(b["awards"], raw_b["n"])
        self.assertTrue(math.isclose(b["dollars"], raw_b["d"], rel_tol=1e-9))

    def test_every_citation_is_a_matching_award(self):
        for q in ["Who holds IT work for the Air Force in Nebraska?", "Which primes subcontract engineering work in Minnesota?",
                  "Which small businesses do engineering in Iowa?"]:
            r = self.rep.report(q)
            matched = {x["key"] for x in self.q(R.MATCHED, R.params(r["filters"]))}
            src = {s["key"]: s for s in r["sources"]}
            for name, rows in r["sections"].items():
                for row in rows:
                    for k in row.get("cites") or []:
                        self.assertIn(k, matched, (q, name))
                        self.assertIn(k, src, (q, name))
            for s in r["sources"]:
                self.assertTrue(s["url"].startswith("https://www.usaspending.gov/award/"), s)
                self.assertTrue(s["recipient"] and s["piid"], s)
            md = R.to_markdown(r)
            self.assertEqual(len(re.findall(r"^\d+\. .* https://www\.usaspending\.gov/award/", md, re.M)), len(r["sources"]))

    def test_firm_profile(self):
        r = self.rep.report("Who can introduce Regency Consulting to new primes?")
        self.assertEqual(r["mode"], "firm")
        self.assertTrue(r["sections"]["subs_for"])
        self.assertTrue(r["sections"]["intros"])

    def test_refusals_run_no_query(self):
        for q in ["What will the Army spend on cloud hosting next year?", "Who buys cybersecurity in Texas?"]:
            r = self.rep.report(q)
            self.assertTrue(r["error"])
            self.assertEqual(r["sections"], {})
            self.assertIn(r["error"]["message"], R.to_markdown(r))

    def test_summary_sums_are_per_award(self):
        # summary and buyers sum a.obligated over OPTIONAL MATCH rows; that equals a per-award sum only while each
        # award has at most one prime firm, one buying sub-agency path and one set-aside. Fail loudly if an import changes that.
        for rel, target in [("AWARDED_TO", "(:Recipient)"), ("SET_ASIDE_FOR", "(:SetAside)"), ("CLASSIFIED_AS", "(:NAICS)")]:
            worst = self.q(f"MATCH (a:Award {{stub:false}})-[:{rel}]->{target} WITH a, count(*) AS n RETURN max(n) AS m", {})[0]["m"]
            self.assertLessEqual(worst, 1, rel)
        worst = self.q("MATCH (a:Award {stub:false})-[:AWARDED_BY]->()-[:PART_OF*0..1]->(sa:SubAgency) "
                       "WITH a, count(sa) AS n RETURN max(n) AS m", {})[0]["m"]
        self.assertLessEqual(worst, 1)

    def test_broad_topic_words_carry_a_note(self):
        r = R.parse("Who buys cybersecurity in South Dakota?", self.rep.names)
        self.assertEqual(r["filters"]["naics"], ["541512", "541519"])
        self.assertTrue(any("No NAICS code is specific to cybersecurity" in n for n in r["notes"]))
        self.assertIn("No NAICS code is specific to cybersecurity", R.to_markdown(self.rep.report("Who buys cybersecurity in South Dakota?")))
        self.assertFalse(R.parse("Who buys engineering services in Minnesota?", self.rep.names)["notes"])
        self.assertTrue(R.parse("Veteran-owned firms for engineering in South Dakota", self.rep.names)["notes"])
        # one- and two-letter words are not description filters ("<b>x</b>" used to match almost everything)
        self.assertEqual(R.parse('IT in Iowa "<b>x</b> network"', self.rep.names)["filters"].get("words"), ["network"])

    def test_out_of_scope_stays_refused_with_flags(self):
        r = self.rep.report("forecast the army budget", {"states": ["SD"]})
        self.assertEqual(r["error"]["kind"], "out_of_scope")

    def test_small_business_dollars_split_by_role(self):
        r = self.rep.report("Which small businesses do engineering in Iowa?")
        for x in r["sections"]["small"]:
            self.assertTrue(math.isclose(x["prime_dollars"] + x["sub_dollars"], x["dollars"], rel_tol=1e-9, abs_tol=1e-6))
            if "sub" not in x["roles"]:
                self.assertEqual(x["sub_dollars"], 0)

    def test_local_model_can_only_fill_known_filters(self):
        got = validate_filters({"naics": ["541512", "999999"], "states": ["sd", "TX"], "set_aside": ["HZC", "NONE", "X"],
                                "buyer": "Department of the Air Force", "fy_from": 2019, "fy_to": "2025",
                                "cypher": "MATCH (n) DETACH DELETE n"}, self.rep.names)
        self.assertEqual(got, {"naics": ["541512"], "states": ["SD"], "set_aside": ["HZC"], "subagency": "5700", "fy_to": 2025})
        self.assertIsNone(validate_filters({"naics": ["1"], "cypher": "x"}, self.rep.names))
        # small local models answer with full state names and short buyer names
        self.assertEqual(validate_filters({"states": ["North Dakota", "nd"], "buyer": "the VA"}, self.rep.names),
                         {"states": ["ND"], "agency": "036"})

    def test_market_json_ships_this_cypher_and_vocab(self):
        m = json.loads(MARKET.read_text())
        self.assertEqual(m["queries"]["sections"], R.SECTIONS)
        self.assertEqual(m["queries"]["firm"], R.FIRM)
        self.assertEqual(m["queries"]["matched"], R.MATCHED)
        self.assertEqual(m["queries"]["sources"], R.SOURCES)
        self.assertEqual(m["vocab"], json.loads(json.dumps(R.VOCAB)))
        self.assertEqual(m["names"], json.loads(json.dumps(self.rep.names)))
        self.assertEqual(sum(1 for a in m["nodes"]["Award"] if a["stub"] is False), 4060)

    def test_browser_teamed_with_is_the_import_cypher(self):
        spec = importlib.util.spec_from_file_location("imp", ROOT / "teaming" / "import.py")
        imp = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(imp)
        js = (ROOT / "web" / "research.js").read_text()
        m = re.search(r"export const TEAMED_WITH = `([^`]*)`", js)
        self.assertEqual(squash(m.group(1)), squash(imp.DERIVE["TEAMED_WITH"]))

    @unittest.skipUnless(shutil.which("node"), "Node is not installed")
    def test_browser_engine_gives_the_same_answers(self):
        qs = [c["q"] for c in CASES]
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
            json.dump(qs, fh)
        res = subprocess.run(["node", str(ROOT / "web" / "report_check.mjs"), fh.name], capture_output=True, text=True, timeout=300)
        Path(fh.name).unlink()
        self.assertEqual(res.returncode, 0, res.stderr[-2000:])
        out = json.loads(res.stdout)
        self.assertEqual(out["counts"]["awards"], 4060)
        for c, js in zip(CASES, out["results"]):
            check_case(self, c, js["parsed"])
            py = self.rep.report(c["q"])
            self.assertEqual(js["parsed"]["read"], py["read"], c["q"])
            self.assertEqual(js["parsed"]["notes"], py["notes"], c["q"])
            self.assertEqual(set(js["sections"]), set(py["sections"]), c["q"])
            for name in py["sections"]:
                self.assertEqual(json.loads(json.dumps(js["sections"][name]), parse_float=lambda x: round(float(x), 2)),
                                 json.loads(json.dumps(py["sections"][name]), parse_float=lambda x: round(float(x), 2)),
                                 (c["q"], name))
            self.assertEqual(js["sources"], [s["key"] for s in py["sources"]], c["q"])
            self.assertEqual(js["markdown"], R.to_markdown(py, today="2026-12-18"), c["q"])


if __name__ == "__main__":
    unittest.main()
