"""Fixed public rules that turn a raw draw into the answer of the newer API endpoints.

A proof stores whole numbers only. Anyone can rebuild the answer from them with these rules, so every
step here uses arithmetic that gives the same bits in every language: + - * / and square root on
IEEE 754 doubles, in a fixed order. The logarithm and cosine are written out as series for that reason;
a library log() or cos() may differ in the last bit from one machine to the next.
The same code, line for line, is in the Python and JavaScript libraries and in the site's proof page.
"""
import math

U48 = 2 ** 48
LN2 = 0.6931471805599453
HALF_PI = 1.5707963267948966
SQRT2 = 1.4142135623730951


def ln_unit(n):
    """Natural log of n / 2^48, for a whole number n from 1 to 2^48."""
    m, e = float(n), -48
    while m >= 2.0:
        m /= 2.0
        e += 1
    if m > SQRT2:
        m /= 2.0
        e += 1
    s = (m - 1.0) / (m + 1.0)
    s2 = s * s
    acc = 0.0
    for k in range(25, 0, -2):          # s + s^3/3 + ... + s^25/25, summed from the small end
        acc = acc * s2 + 1.0 / k
    return e * LN2 + 2.0 * s * acc


def _sin(x):
    x2, acc = x * x, 0.0
    for k in range(19, 1, -2):          # terms to x^19, for 0 <= x <= pi/4
        acc = (acc + 1.0) * (-x2 / (k * (k - 1)))
    return x * (acc + 1.0)


def _cos(x):
    x2, acc = x * x, 0.0
    for k in range(18, 0, -2):          # terms to x^18
        acc = (acc + 1.0) * (-x2 / (k * (k - 1)))
    return acc + 1.0


def cos_turn(b):
    """cos(2 * pi * b / 2^48) for a whole number b from 0 to 2^48 - 1."""
    q, r = divmod(b, 2 ** 46)
    t = r / 2 ** 46                     # where in the quarter turn, 0 up to 1
    if t > 0.5:
        c, s = _sin((1.0 - t) * HALF_PI), _cos((1.0 - t) * HALF_PI)
    else:
        c, s = _cos(t * HALF_PI), _sin(t * HALF_PI)
    return (c, -s, -c, s)[q]


def gaussian(r, mean, sd, places):
    """Box-Muller: each pair of 48-bit numbers gives one value, rounded to the asked decimal places."""
    p = float(10 ** places)
    out = []
    for i in range(0, len(r) - 1, 2):
        z = math.sqrt(-2.0 * ln_unit(r[i] + 1)) * cos_turn(r[i + 1])
        out.append(math.floor((mean + sd * z) * p + 0.5) / p)
    return out


def seed(r, bits):
    """Bytes read as one big number, first byte first; extra low bits are dropped."""
    v = int.from_bytes(bytes(r), "big") >> (8 * len(r) - bits)
    return {"seed": str(v), "hex": "%0*x" % (-(-bits // 4), v), "bits": bits}


def uuid7(b, ms):
    """RFC 9562 version 7: 48 bits of time in milliseconds, then 74 random bits from ten drawn bytes."""
    h = "%012x" % ms + "%02x%02x" % (0x70 | (b[0] & 0x0F), b[1]) + "%02x" % (0x80 | (b[2] & 0x3F)) + "".join("%02x" % x for x in b[3:10])
    return f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}"


def assign(r, ids, arms, ratio, block):
    """Permuted blocks. A block holds each arm as many times as its ratio share, repeated to fill the block.
    Each block's drawn order places those slots; people take the slots in the order they were listed."""
    unit = [a for a, w in enumerate(ratio) for _ in range(w)]
    slots = [unit[k % len(unit)] for k in range(block)]
    pairs, counts = [], {a: 0 for a in arms}
    for p, who in enumerate(ids):
        arm = arms[slots[r[p // block][p % block]]]
        pairs.append([who, arm])
        counts[arm] += 1
    return {"assignments": pairs, "counts": counts}
