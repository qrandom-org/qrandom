import hashlib
import io
import json
import unittest
import urllib.error

import importlib

V = importlib.import_module("qrandom_org.verify")

REC = b'{"batch": "20270101-000000", "blocks": []}'
FP = hashlib.sha256(REC).hexdigest()


def site(files):
    def get(url, timeout):
        path = url.split("example.test", 1)[1]
        if path not in files:
            raise urllib.error.HTTPError(url, 404, "Not Found", {}, io.BytesIO(b""))
        return files[path] if isinstance(files[path], bytes) else json.dumps(files[path]).encode()
    return get


def older(list_fp=None, held=FP):
    """A site where 20270101-000000 is from before the chain: the next batch has no prev, and a list seals the earlier ones."""
    lst = json.dumps({"v": 1, "through": "20270101-000130", "n": 2, "files": [["20270101-000000", held], ["20270101-000130", "a" * 64]]}).encode()
    return {"/data/commit/day/20270101.json": {"batches": [{"batch": b} for b in ("20270101-000000", "20270101-000130", "20270101-000300")]},
            "/data/commit/20270101-000130.json": {"blocks": []},
            "/data/commit/anchor.json": lst,
            "/data/commit/20270101-000300.json": {"prev": {"batch": "20270101-000130", "sha256": "b" * 64},
                                                  "anchor": {"sha256": list_fp or hashlib.sha256(lst).hexdigest()}}}


class Chain(unittest.TestCase):
    def run_check(self, files):
        old, V._get = V._get, site(files)
        try:
            return V._chain_check("20270101-000000", REC, "https://example.test", 5)
        finally:
            V._get = old

    def day(self, *ids):
        return {"day": ids[0][:8], "batches": [{"batch": i} for i in ids]}

    def test_sealed_by_the_next_batch(self):
        state, _ = self.run_check({"/data/commit/day/20270101.json": self.day("20270101-000000", "20270101-000130"),
                                   "/data/commit/20270101-000130.json": {"prev": {"batch": "20270101-000000", "sha256": FP}}})
        self.assertEqual(state, "ok")

    def test_next_batch_on_a_later_day(self):
        state, _ = self.run_check({"/data/commit/day/20270101.json": self.day("20270101-000000"),
                                   "/data/commit/recent.json": {"days": [{"day": "20270101"}, {"day": "20270103"}]},
                                   "/data/commit/day/20270103.json": self.day("20270103-000500"),
                                   "/data/commit/20270103-000500.json": {"prev": {"batch": "20270101-000000", "sha256": FP}}})
        self.assertEqual(state, "ok")

    def test_a_changed_record_fails(self):
        state, _ = self.run_check({"/data/commit/day/20270101.json": self.day("20270101-000000", "20270101-000130"),
                                   "/data/commit/20270101-000130.json": {"prev": {"batch": "20270101-000000", "sha256": "0" * 64}}})
        self.assertEqual(state, "failed")

    def test_newest_batch_waits(self):
        state, _ = self.run_check({"/data/commit/day/20270101.json": self.day("20270101-000000"),
                                   "/data/commit/recent.json": {"days": [{"day": "20270101"}]}})
        self.assertEqual(state, "waiting")

    def test_batch_from_before_the_chain_waits(self):
        state, detail = self.run_check({"/data/commit/day/20270101.json": self.day("20270101-000000", "20270101-000130"),
                                        "/data/commit/20270101-000130.json": {"blocks": []}})
        self.assertEqual(state, "waiting")
        self.assertIn("before", detail)

    def test_earlier_batch_sealed_by_the_list(self):
        state, detail = self.run_check(older())
        self.assertEqual(state, "ok")
        self.assertIn("older than the chain", detail)

    def test_a_changed_list_fails(self):
        self.assertEqual(self.run_check(older(list_fp="0" * 64))[0], "failed")

    def test_a_changed_earlier_record_fails(self):
        self.assertEqual(self.run_check(older(held="0" * 64))[0], "failed")

    def test_unreadable_lists_wait(self):
        self.assertEqual(self.run_check({})[0], "waiting")


if __name__ == "__main__":
    unittest.main()
