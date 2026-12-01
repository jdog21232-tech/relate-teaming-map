"""The optional LLM layer must never write. Two locks: read_only_guard() and the read-only store connection.
Run: python -m unittest discover tests   (no LLM, no network, no key needed)"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from teaming.llm import WriteRefused, read_only_guard  # noqa: E402

READS = [
    "MATCH (n) RETURN n.name AS answer LIMIT 1",
    "MATCH (r:Recipient {name:'SET DELETE CREATE'}) RETURN r",  # write words inside a string are fine
    "CALL { MATCH (n) RETURN n } RETURN n",
    "MATCH (n) RETURN n;",
]
WRITES = [
    "CREATE (:X)", "MATCH (n) DETACH DELETE n", "MATCH (n) SET n.x = 1", "MATCH (n) RETURN n; CREATE (:X)",
    "MERGE (a:A)", "LOAD CSV FROM 'x' AS r RETURN r", "MATCH (n) CALL { CREATE (:X) } IN TRANSACTIONS RETURN 1",
    "CALL db.index.fulltext.drop('x')", "match (n) remove n.x", "MATCH (n) /* x */ FOREACH (x IN [1] | CREATE (:Y))",
    "USE system MATCH (n) RETURN n", "DROP INDEX award_text", "", "RETURN 1 // CREATE\nCREATE (:Z)",
]


class Guard(unittest.TestCase):
    def test_reads_pass(self):
        for q in READS:
            read_only_guard(q)

    def test_writes_refused(self):
        for q in WRITES:
            with self.assertRaises(WriteRefused, msg=q):
                read_only_guard(q)

    def test_store_connection_is_read_only(self):
        import relate
        db = relate.connect(str(ROOT / "store" / "teaming.rl"), read_only=True)
        with self.assertRaises(Exception):
            db.execute("CREATE (:ShouldNotExist)")
        self.assertEqual(db.execute("MATCH (n:ShouldNotExist) RETURN count(n) AS c").single()["c"], 0)
        db.close()


if __name__ == "__main__":
    unittest.main()
