"""Reads an OpenTimestamps proof file.

A proof is a chain of small steps (add bytes in front, add bytes behind, hash) that
starts at a file's SHA-256 fingerprint. A finished proof ends in "Bitcoin block
<height>": the value reached at that point is the Merkle root that the block's own
header carries. A proof that has not reached Bitcoin yet ends in the address of a
calendar server instead.
"""
import hashlib

_HEAD = bytes.fromhex("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294" "0108")
_BITCOIN = bytes.fromhex("0588960d73d71901")
_PENDING = bytes.fromhex("83dfe30d2ef90c8e")


def _varuint(b, i):
    n = shift = 0
    while True:
        if i >= len(b):
            raise ValueError("the timestamp proof is cut short")
        c = b[i]
        i += 1
        n |= (c & 0x7F) << shift
        shift += 7
        if not c & 0x80:
            return n, i


def _varbytes(b, i):
    n, j = _varuint(b, i)
    if n > 4096 or j + n > len(b):
        raise ValueError("the timestamp proof has a bad length")
    return b[j:j + n], j + n


def read_timestamp(data):
    """Read a proof. Returns {"digest": hex, "bitcoin": [{"height", "root"}], "pending": [url]}.

    digest is the SHA-256 fingerprint the proof starts from. root is the Merkle root
    the proof ends in, written the way Bitcoin tools show it.
    """
    b = bytes(data)
    if len(b) < len(_HEAD) + 33 or b[:len(_HEAD)] != _HEAD:
        raise ValueError("not an OpenTimestamps proof of a SHA-256 fingerprint")
    digest = b[len(_HEAD):len(_HEAD) + 32]
    out = {"digest": digest.hex(), "bitcoin": [], "pending": []}

    def node(msg, i, depth):
        if depth > 64:
            raise ValueError("the timestamp proof is nested too deeply")
        while True:
            if i >= len(b):
                raise ValueError("the timestamp proof is cut short")
            op = b[i]
            i += 1
            if op == 0xFF:
                i = node(msg, i, depth + 1)
            elif op == 0x00:
                if i + 8 > len(b):
                    raise ValueError("the timestamp proof is cut short")
                tag = b[i:i + 8]
                payload, j = _varbytes(b, i + 8)
                if tag == _BITCOIN:
                    out["bitcoin"].append({"height": _varuint(payload, 0)[0], "root": msg[::-1].hex()})
                elif tag == _PENDING:
                    try:
                        out["pending"].append(_varbytes(payload, 0)[0].decode("utf-8"))
                    except ValueError:
                        pass
                return j
            elif op == 0x08:
                msg = hashlib.sha256(msg).digest()
            elif op in (0xF0, 0xF1):
                arg, i = _varbytes(b, i)
                msg = msg + arg if op == 0xF0 else arg + msg
            else:
                raise ValueError("the timestamp proof uses a step this library does not know")

    if node(digest, len(_HEAD) + 32, 0) != len(b):
        raise ValueError("the timestamp proof has extra bytes at the end")
    out["bitcoin"].sort(key=lambda x: x["height"])
    return out
