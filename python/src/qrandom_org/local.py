"""Secrets built on your own machine: passwords, tokens, framework keys and codes.

Nothing made here is sent anywhere. One call fetches private quantum bytes (no proof, nothing kept),
they are mixed with randomness from your own operating system, and the secret is built locally from
the mix. Neither source alone decides the result: it is as strong as the stronger of the two.
"""
import base64
import hashlib
import hmac
import os

LOWER = "abcdefghijklmnopqrstuvwxyz"
UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIGITS = "0123456789"
SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?"
DJANGO = "abcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*(-_=+)"
BASE62 = DIGITS + UPPER + LOWER
CODE_SETS = {"safe": "23456789ABCDEFGHJKLMNPQRSTUVWXYZ", "alnum": UPPER + DIGITS, "letters": UPPER, "digits": DIGITS}
# kind: (environment variable, how it is built)
SECRET_KINDS = {
    "jwt256": ("JWT_SECRET", lambda m: _b64url(m.read(32))),
    "jwt384": ("JWT_SECRET", lambda m: _b64url(m.read(48))),
    "jwt512": ("JWT_SECRET", lambda m: _b64url(m.read(64))),
    "nextauth": ("AUTH_SECRET", lambda m: base64.b64encode(m.read(32)).decode()),
    "django": ("SECRET_KEY", lambda m: m.text(DJANGO, 50)),
    "laravel": ("APP_KEY", lambda m: "base64:" + base64.b64encode(m.read(32)).decode()),
    "rails": ("SECRET_KEY_BASE", lambda m: m.read(64).hex()),
    "flask": ("SECRET_KEY", lambda m: m.read(32).hex()),
    "express": ("SESSION_SECRET", lambda m: _b64url(m.read(32))),
    "symfony": ("APP_SECRET", lambda m: m.read(16).hex()),
}


def _b64url(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


class Mixer:
    """A byte stream keyed by local randomness and fed with quantum bytes: HMAC-SHA256(local, quantum + counter)."""

    def __init__(self, quantum, local=None):
        if len(quantum) < 32:
            raise ValueError("need at least 32 quantum bytes")
        self._key = local if local is not None else os.urandom(32)
        self._q = bytes(quantum)
        self._n = 0
        self._buf = b""

    def read(self, n):
        while len(self._buf) < n:
            self._buf += hmac.new(self._key, self._q + self._n.to_bytes(8, "big"), hashlib.sha256).digest()
            self._n += 1
        out, self._buf = self._buf[:n], self._buf[n:]
        return out

    def below(self, k):
        """A whole number from 0 to k - 1, every value equally likely (k up to 65,536)."""
        if not 1 <= k <= 65536:
            raise ValueError("k must be 1 to 65,536")
        size = 1 if k <= 256 else 2
        top = 256 ** size - (256 ** size) % k
        while True:
            v = int.from_bytes(self.read(size), "big")
            if v < top:
                return v % k

    def text(self, chars, length):
        return "".join(chars[self.below(len(chars))] for _ in range(length))


def password(m, length=20, lower=True, upper=True, digits=True, symbols=True, exclude=""):
    sets = [s for on, s in ((lower, LOWER), (upper, UPPER), (digits, DIGITS), (symbols, SYMBOLS)) if on]
    sets = ["".join(c for c in s if c not in exclude) for s in sets]
    sets = [s for s in sets if s]
    if not sets:
        raise ValueError("switch on at least one kind of character")
    if not len(sets) <= length <= 256:
        raise ValueError("length must be %d to 256" % len(sets))
    chars = "".join(sets)
    while True:                         # drawn again until every chosen kind is present: all such passwords stay equally likely
        p = m.text(chars, length)
        if all(any(c in s for c in p) for s in sets):
            return p


def token(m, nbytes=32, format="hex", prefix=""):  # noqa: A002
    if not 16 <= nbytes <= 1024:
        raise ValueError("nbytes must be 16 to 1,024")
    if format == "hex":
        body = m.read(nbytes).hex()
    elif format == "base64url":
        body = _b64url(m.read(nbytes))
    elif format == "base62":
        body = m.text(BASE62, -(-nbytes * 8 * 1000 // 5954))      # as many characters as hold the same number of bits
    else:
        raise ValueError("format must be hex, base64url or base62")
    return prefix + body


def secret_key(m, kind="django"):
    if kind not in SECRET_KINDS:
        raise ValueError("kind must be one of: " + ", ".join(SECRET_KINDS))
    return SECRET_KINDS[kind][1](m)


def codes(m, count=10, length=12, group=4, chars="safe", prefix=""):
    chars = "".join(dict.fromkeys(CODE_SETS.get(chars, chars)))
    if len(chars) < 2:
        raise ValueError("chars must hold at least 2 different characters")
    if not 1 <= count <= 10000 or not 4 <= length <= 64:
        raise ValueError("count must be 1 to 10,000 and length 4 to 64")
    if len(chars) ** length < count * 1000:
        raise ValueError("these codes are too short for that many: a guess would hit one too often")
    seen, out = set(), []
    while len(out) < count:
        c = m.text(chars, length)
        if c in seen:
            continue
        seen.add(c)
        out.append(prefix + ("-".join(c[i:i + group] for i in range(0, length, group)) if group else c))
    return out
