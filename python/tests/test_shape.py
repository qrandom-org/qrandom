"""Rebuilding an API answer from a proof, and catching a proof that was changed."""
import hashlib
import json
import os
import unittest

from qrandom_org import shape, verify


def proof(tool, spec, result, ctx=None, data=b""):
    return {"id": "TEST", "v": 1, "engine": "qr-engine/1", "time": "2026-01-01T00:00:00.000Z", "tool": tool, "spec": spec,
            "ctx": ctx, "result": result, "bytes_hex": data.hex(), "bytes_sha256": hashlib.sha256(data).hexdigest(), "segments": []}


class Shape(unittest.TestCase):
    def test_shared_vectors(self):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "vectors", "shape.json")
        with open(path, encoding="utf-8") as f:
            cases = json.load(f)["cases"]
        self.assertGreaterEqual(len(cases), 16)
        for c in cases:
            self.assertEqual(shape(proof(c["tool"], {}, c["result"], c["ctx"])), c["want"], c["tool"])

    def test_shapes(self):
        ints = {"op": "ints", "lo": 0, "hi": 9, "count": 1, "unique": False}
        self.assertEqual(shape(proof("api-coin", ints, [1, 0])), ["heads", "tails"])
        self.assertEqual(shape(proof("api-dice", {}, [[3, 4], [20]])), {"rolls": [[3, 4], [20]], "total": 27})
        self.assertEqual(shape(proof("api-pick", ints, [2, 0], {"items": ["a", "b", "c"]})), ["c", "a"])
        self.assertEqual(shape(proof("api-strings", ints, [0, 1, 2, 2], {"chars": "xyz", "length": 2})), ["xy", "zz"])
        self.assertEqual(shape(proof("api-decimals", ints, [5, 123456], {"places": 6})), [0.000005, 0.123456])
        self.assertEqual(shape(proof("api-bytes", ints, [0, 255], {"format": "hex"})), "00ff")
        self.assertEqual(shape(proof("api-bytes", ints, [0, 255], {"format": "base64"})), "AP8=")
        self.assertEqual(shape(proof("api-teams", ints, [3, 0, 2, 1], {"items": list("abcd"), "teams": 2})), {"teams": [["d", "c"], ["a", "b"]]})
        self.assertEqual(shape(proof("api-cards", ints, [0, 13, 51, 62], {"jokers": False})), ["AS", "AH", "KC", "JS"])
        self.assertEqual(shape(proof("api-cards", ints, [52, 53, 54], {"jokers": True})), ["JOKER", "JOKER", "AS"])
        self.assertEqual(shape(proof("api-sets", {}, [[5, 1], [9, 2]], {"sort": True})), [[1, 5], [2, 9]])
        self.assertEqual(shape(proof("api-uuids", ints, list(range(16)), {})), ["00010203-0405-4607-8809-0a0b0c0d0e0f"])

    def test_weighted_pick(self):
        ctx = {"items": ["a", "b"], "weights": [1, 2], "count": 2}
        uniq = {"op": "ints", "lo": 0, "hi": 2, "count": 3, "unique": True}
        self.assertEqual(shape(proof("api-pick", uniq, [2, 1, 0], ctx)), ["b", "a"])
        rep = {"op": "ints", "lo": 0, "hi": 2, "count": 2, "unique": False}
        self.assertEqual(shape(proof("api-pick", rep, [2, 2], ctx)), ["b", "b"])

    def test_not_an_api_call(self):
        self.assertIsNone(shape(proof("wheel", {}, 2)))
        self.assertIsNone(shape(proof("api-pick", {}, [0], {"items_count": 5000})))

    def test_changed_proof_fails(self):
        spec = {"op": "ints", "lo": 1, "hi": 6, "count": 1, "unique": False}
        good = proof("number", spec, [3], data=b"\x02")

        def states(p, **kw):
            return {c.name: c.state for c in verify(p, **kw).checks}

        self.assertEqual((states(good)["bytes"], states(good)["rerun"]), ("ok", "ok"))
        self.assertEqual(states(dict(good, result=[4]))["rerun"], "failed")
        self.assertEqual(states(dict(good, bytes_hex="03"))["bytes"], "failed")
        self.assertEqual(states(dict(good, engine="qr-engine/9"))["engine"], "failed")
        self.assertEqual(states(good, expect=[4])["result"], "failed")
        self.assertEqual(states(good, expect=[3])["result"], "ok")
        # a proof that does not say where its bytes came from is not a pass
        self.assertTrue(verify(good).failed)


if __name__ == "__main__":
    unittest.main()
