import json
import pathlib
import unittest

from qrandom_org import Check, Report, read_timestamp

V = json.loads((pathlib.Path(__file__).resolve().parents[2] / "vectors" / "timestamp.json").read_text(encoding="utf-8"))


class TimestampTest(unittest.TestCase):
    def test_reads_the_published_proof(self):
        t = read_timestamp(bytes.fromhex(V["ots_hex"]))
        self.assertEqual(t["digest"], V["record_sha256"])
        self.assertEqual(t["bitcoin"], V["bitcoin"])

    def test_refuses_other_files(self):
        with self.assertRaises(ValueError):
            read_timestamp(bytes(80))
        with self.assertRaises(ValueError):
            read_timestamp(bytes.fromhex(V["ots_hex"])[:-5])

    def test_waiting_is_listed_but_not_counted(self):
        r = Report("X", [Check("bytes", "ok", ""), Check("timestamp", "waiting", "")])
        self.assertTrue(r.ok)
        self.assertEqual(r.state, "ok")
        self.assertTrue(r.waiting)
        self.assertFalse(Report("X", [Check("timestamp", "waiting", "")]).ok)
        self.assertEqual(Report("X", [Check("bytes", "ok", ""), Check("timestamp", "failed", "")]).state, "failed")


if __name__ == "__main__":
    unittest.main()
