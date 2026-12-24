"""The engine must give the service's exact results on the shared test vectors."""
import json
import os
import unittest

from qrandom_org import engine

VECTORS = os.path.join(os.path.dirname(__file__), "..", "..", "vectors", "engine.json")


class EngineVectors(unittest.TestCase):
    def test_vectors(self):
        with open(VECTORS, encoding="utf-8") as f:
            vectors = json.load(f)
        self.assertGreater(len(vectors), 100)
        for v in vectors:
            data = bytes.fromhex(v["bytes_hex"])
            src = engine.ByteSource(data)
            self.assertEqual(engine.run(v["spec"], src), v["result"], v["spec"])
            self.assertEqual(src.used, len(data), v["spec"])

    def test_runs_out(self):
        with self.assertRaises(EOFError):
            engine.run({"op": "ints", "lo": 1, "hi": 6, "count": 5, "unique": False}, engine.ByteSource(b"\x01"))


if __name__ == "__main__":
    unittest.main()
