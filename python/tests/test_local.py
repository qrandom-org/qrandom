"""The local secret helpers: the mixing stream and the shapes of what they build."""
import base64
import hashlib
import hmac
import re
import unittest

from qrandom_org import local

Q, LOC = bytes(range(64)), bytes(range(100, 132))


class Local(unittest.TestCase):
    def test_stream(self):
        want = b"".join(hmac.new(LOC, Q + n.to_bytes(8, "big"), hashlib.sha256).digest() for n in (0, 1))
        self.assertEqual(local.Mixer(Q, LOC).read(64), want)
        with self.assertRaises(ValueError):
            local.Mixer(b"short")

    def test_below(self):
        m = local.Mixer(Q)
        seen = {m.below(62) for _ in range(4000)}
        self.assertEqual(seen, set(range(62)))
        self.assertLess(m.below(1000), 1000)

    def test_helpers(self):
        m = local.Mixer(Q)
        for _ in range(50):
            p = local.password(m, 4)
            self.assertTrue(re.search("[a-z]", p) and re.search("[A-Z]", p) and re.search("[0-9]", p) and any(c in local.SYMBOLS for c in p), p)
        self.assertRegex(local.password(m, 30, symbols=False, exclude="l1O0"), r"^[a-km-zA-NP-Z2-9]{30}$")
        self.assertRegex(local.token(m), r"^[0-9a-f]{64}$")
        self.assertRegex(local.token(m, 24, "base64url", "sk_"), r"^sk_[A-Za-z0-9_-]{32}$")
        self.assertRegex(local.token(m, format="base62"), r"^[0-9A-Za-z]{43}$")
        self.assertEqual(len(local.secret_key(m, "django")), 50)
        self.assertRegex(local.secret_key(m, "rails"), r"^[0-9a-f]{128}$")
        self.assertEqual(len(base64.b64decode(local.secret_key(m, "laravel")[7:])), 32)
        for k in local.SECRET_KINDS:
            self.assertGreaterEqual(len(local.secret_key(m, k)), 32, k)
        cs = local.codes(m, 500, 8)
        self.assertEqual(len(set(cs)), 500)
        self.assertTrue(all(re.fullmatch("[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}", c) for c in cs))
        for bad in (lambda: local.codes(m, 1000, 4, 0, "digits"), lambda: local.password(m, 2), lambda: local.secret_key(m, "nope")):
            with self.assertRaises(ValueError):
                bad()


if __name__ == "__main__":
    unittest.main()
