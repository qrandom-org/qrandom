"""The QRandom mapping engine, version qr-engine/1.

Turns a stream of random bytes into results. Every operation is deterministic
given the bytes, so a proof (the request plus the bytes it used) can be re-run
by anyone. This is the same code the QRandom service runs.

Rules
- uint(bits): read ceil(bits/8) bytes big-endian, keep the low `bits` bits.
- below(n): 0 if n == 1 (no bytes); else bits = bit_length(n-1); repeat
  uint(bits) until the value is < n (rejection sampling, no modulo bias).
- ints: count x (lo + below(hi-lo+1)), or with unique=True a partial
  Fisher-Yates over the virtual list lo..hi, in draw order.
- pick: weighted choice; r = below(sum(weights)); the first index whose
  running total exceeds r.
- dice: for each group [count, sides], count x (1 + below(sides)).
- batch: run each item in order on the same byte stream.
"""

ENGINE_VERSION = "qr-engine/1"


class ByteSource:
    """Reads from a fixed run of bytes and records how many were used."""

    def __init__(self, data):
        self._data = bytes(data)
        self.used = 0

    def read(self, n):
        chunk = self._data[self.used:self.used + n]
        if len(chunk) != n:
            raise EOFError("random byte source exhausted")
        self.used += n
        return chunk

    def uint(self, bits):
        v = int.from_bytes(self.read((bits + 7) // 8), "big")
        return v & ((1 << bits) - 1)

    def below(self, n):
        if n < 1:
            raise ValueError("below(n) needs n >= 1")
        if n == 1:
            return 0
        bits = (n - 1).bit_length()
        while True:
            v = self.uint(bits)
            if v < n:
                return v


def run(spec, src):
    """Run a request spec against a ByteSource and return the raw result."""
    op = spec["op"]
    if op == "ints":
        lo, hi, count = spec["lo"], spec["hi"], spec["count"]
        span = hi - lo + 1
        if not spec.get("unique"):
            return [lo + src.below(span) for _ in range(count)]
        swapped, out = {}, []
        for i in range(count):
            j = i + src.below(span - i)
            vj, vi = swapped.get(j, j), swapped.get(i, i)
            swapped[j], swapped[i] = vi, vj
            out.append(lo + vj)
        return out
    if op == "pick":
        ws = spec["weights"]
        r = src.below(sum(ws))
        acc = 0
        for i, w in enumerate(ws):
            acc += w
            if r < acc:
                return i
        raise AssertionError("unreachable")
    if op == "dice":
        return [[1 + src.below(s) for _ in range(c)] for c, s in spec["groups"]]
    if op == "batch":
        return [run(it, src) for it in spec["items"]]
    raise ValueError("unknown op: %r" % (op,))
