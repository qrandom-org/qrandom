"""Check a QRandom proof without trusting the service that issued it.

A proof records the request, the random bytes it used and where those bytes
sit in the published stream. Checking it means:

1. the bytes still match their fingerprint,
2. re-running the open mapping code on those bytes gives the same result,
3. the block the bytes came from had its fingerprint published before the draw,
4. the published block really holds those bytes at the stated place,
5. the published fingerprints were timestamped in the Bitcoin blockchain, so the
   date in step 3 is not only the service's word.

Steps 3 and 4 read public files from the site. Step 4 can be "pending": a block
is published once the service has finished using it, usually within 20 minutes.

Step 5 reads the batch's OpenTimestamps proof from the site and one block header
from a public Bitcoin block explorer. It is "waiting" until the timestamp reaches
Bitcoin (a few hours after the batch is committed) or when the explorer cannot be
reached. A waiting step is not counted: it never turns a good report into a failed
or pending one. Pass timestamp=False to skip it.

6. the batch committed next carries the fingerprint of this batch's lock-in record
   (its "prev" entry), so the record cannot be changed or removed without the next
   one failing to match.

Step 6 reads only files from the site. It is "waiting", and not counted, for the
newest batch (nothing follows it yet). A batch committed before the records were
chained is looked up in the list of earlier records (data/commit/anchor.json), whose
fingerprint the first chained batch carries. Pass chain=False to skip it.
"""
import base64
import datetime as dt
import hashlib
import json
import urllib.error
import urllib.request
import uuid

from . import engine, shapes
from .ots import read_timestamp

SITE = "https://www.qrandom.org"
EXPLORER = "https://mempool.space"
USER_AGENT = "qrandom-org-python"

OK, FAILED, PENDING, WAITING = "ok", "failed", "pending", "waiting"

_RANKS = ("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K")
_SUITS = ("S", "H", "D", "C")


class Check:
    """One step of a verification: a name, a state (ok, failed, pending or waiting) and a sentence."""

    def __init__(self, name, state, detail):
        self.name, self.state, self.detail = name, state, detail

    def __repr__(self):
        return "Check(%r, %r, %r)" % (self.name, self.state, self.detail)


class Report:
    """The outcome of checking a proof.

    ok       every check passed
    pending  nothing failed, but the random data is not public yet; check again later
    failed   at least one check failed

    A check in the "waiting" state (the Bitcoin timestamp before it can be confirmed, or
    the link from the next batch before there is one) is listed but not counted: `counted` holds the checks that decide the state.
    """

    def __init__(self, proof_id, checks):
        self.proof_id, self.checks = proof_id, checks

    @property
    def failed(self):
        return any(c.state == FAILED for c in self.checks)

    @property
    def pending(self):
        return not self.failed and any(c.state == PENDING for c in self.checks)

    @property
    def counted(self):
        return [c for c in self.checks if c.state != WAITING]

    @property
    def waiting(self):
        return any(c.state == WAITING for c in self.checks)

    @property
    def ok(self):
        return bool(self.counted) and all(c.state == OK for c in self.counted)

    @property
    def state(self):
        return FAILED if self.failed else PENDING if self.pending else OK

    def __bool__(self):
        return self.ok

    def __str__(self):
        lines = ["Proof %s: %s" % (self.proof_id, self.state)]
        lines += ["  [%s] %s: %s" % (c.state, c.name, c.detail) for c in self.checks]
        return "\n".join(lines)

    def __repr__(self):
        return "Report(%r, state=%r, checks=%d)" % (self.proof_id, self.state, len(self.checks))


def _get(url, timeout):
    req = urllib.request.Request(url, headers={"user-agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_proof(proof_id, base_url=SITE, timeout=30):
    """Download a proof by its id. Needs no API key."""
    pid = str(proof_id).strip().rstrip("/").split("/")[-1].upper()
    try:
        return json.loads(_get("%s/api/proof?id=%s" % (base_url.rstrip("/"), pid), timeout))
    except urllib.error.HTTPError as e:
        raise LookupError("proof %s: the site answered %s" % (pid, e.code)) from None


def _when(text):
    return dt.datetime.fromisoformat(str(text).replace("Z", "+00:00"))


def shape(proof):
    """The developer API's answer rebuilt from a proof, or None when the proof is not an API call
    or does not carry what is needed (a very long item list is stored as a fingerprint only).

    A proof stores the raw draw: indexes and numbers. The API turns those into heads and tails,
    names, cards and so on by fixed public rules; this repeats them.
    """
    tool, r, c = proof.get("tool") or "", proof.get("result"), proof.get("ctx") or {}
    if not tool.startswith("api-"):
        return None
    what = tool[4:]
    try:
        if what == "integers":
            return r
        if what == "dice":
            return {"rolls": r, "total": sum(sum(g) for g in r)}
        if what == "coin":
            return ["heads" if x else "tails" for x in r]
        if what in ("pick", "shuffle"):
            items = c["items"]
            if "weights" in c:
                owner = [i for i, w in enumerate(c["weights"]) for _ in range(w)]
                if not proof["spec"].get("unique"):
                    return [items[owner[t]] for t in r]
                seen = list(dict.fromkeys(owner[t] for t in r))
                return [items[i] for i in seen[:c["count"]]]
            return [items[i] for i in r]
        if what == "strings":
            chars, n = c["chars"], c["length"]
            return ["".join(chars[i] for i in r[k:k + n]) for k in range(0, len(r), n)]
        if what == "uuids" and str(c.get("format", "")).startswith("uuid7"):
            return sorted(shapes.uuid7(r[k:k + 10], c["ms"]) for k in range(0, len(r), 10))
        if what == "uuids":
            out = []
            for k in range(0, len(r), 16):
                b = bytearray(r[k:k + 16])
                b[6] = (b[6] & 0x0F) | 0x40
                b[8] = (b[8] & 0x3F) | 0x80
                out.append(str(uuid.UUID(bytes=bytes(b))))
            return out
        if what == "decimals":
            places = c["places"]
            return [round(x / 10 ** places, places) for x in r]
        if what == "bytes":
            return bytes(r).hex() if c.get("format", "hex") == "hex" else base64.b64encode(bytes(r)).decode()
        if what == "teams":
            items, n = c["items"], c["teams"]
            return {"teams": [[items[i] for i in r[t::n]] for t in range(n)]}
        if what == "cards":
            per = 54 if c.get("jokers") else 52
            return ["JOKER" if x % per >= 52 else _RANKS[x % per % 13] + _SUITS[x % per // 13] for x in r]
        if what == "sets":
            return [sorted(s) for s in r] if c.get("sort") else r
        if what == "gaussian":
            return shapes.gaussian(r, float(c["mean"]), float(c["sd"]), c["places"])
        if what == "seed":
            return shapes.seed(r, c["bits"])
        if what == "assign":
            ids = c["items"] if "items" in c else list(range(1, c["n"] + 1))
            return shapes.assign(r, ids, c["arms"], c["ratio"], c["block"])
    except (KeyError, TypeError, IndexError):
        return None
    return None


def _timestamp_check(batch, record, base, timeout, explorer):
    """Step 5 for one batch: its lock-in record (the raw bytes of the commit file) against the Bitcoin blockchain."""
    try:
        stamp = read_timestamp(_get("%s/data/commit/%s.ots" % (base, batch), timeout))
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return WAITING, "Batch %s has no outside timestamp yet. One is requested when a batch is committed." % batch
        return WAITING, "The timestamp proof of batch %s could not be loaded: the site answered %s." % (batch, e.code)
    except (urllib.error.URLError, OSError, ValueError) as e:
        return WAITING, "The timestamp proof of batch %s could not be read: %s." % (batch, e)
    if stamp["digest"] != hashlib.sha256(record).hexdigest():
        return FAILED, "The timestamp proof published for batch %s does not start from its lock-in record." % batch
    if not stamp["bitcoin"]:
        return WAITING, ("The lock-in record of batch %s has been sent for an outside timestamp. "
                         "It reaches the Bitcoin blockchain a few hours after the batch is committed." % batch)
    height, root = stamp["bitcoin"][0]["height"], stamp["bitcoin"][0]["root"]
    try:
        block_hash = _get("%s/api/block-height/%d" % (explorer, height), min(timeout, 8)).decode("ascii", "replace").strip()
        if len(block_hash) != 64 or any(ch not in "0123456789abcdef" for ch in block_hash):
            raise ValueError("no such block")
        block = json.loads(_get("%s/api/block/%s" % (explorer, block_hash), min(timeout, 8)))
        if not isinstance(block, dict) or not isinstance(block.get("merkle_root"), str):
            raise ValueError("no block header")
    except (urllib.error.URLError, OSError, ValueError) as e:
        return WAITING, ("The timestamp proof of batch %s ends in Bitcoin block %d, but the block explorer (%s) "
                         "could not be reached to compare it: %s." % (batch, height, explorer, e))
    if block["merkle_root"] != root:
        return FAILED, ("The timestamp proof of batch %s ends in %s, which is not the root in the header of Bitcoin block %d (%s)."
                        % (batch, root, height, block["merkle_root"]))
    mined = block.get("timestamp")
    if isinstance(mined, int):
        at = dt.datetime.fromtimestamp(mined, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        return OK, "The lock-in record of batch %s is in Bitcoin block %d, mined at %s." % (batch, height, at)
    return OK, "The lock-in record of batch %s is in Bitcoin block %d, whose header carries the value the proof ends in." % (batch, height)


def _next_batch(batch, base, timeout):
    """The id of the batch committed after this one, None when there is none yet. Read from the published day lists."""
    def day_list(day):
        try:
            return sorted(b["batch"] for b in json.loads(_get("%s/data/commit/day/%s.json" % (base, day), timeout)).get("batches", []))
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return []
            raise
    day = batch[:8]
    here = day_list(day)
    if batch not in here:
        return None
    if here[-1] != batch:
        return here[here.index(batch) + 1]
    recent = json.loads(_get("%s/data/commit/recent.json" % base, timeout))
    later = sorted(d["day"] for d in recent.get("days", []) if d.get("day", "") > day)
    nxt = day_list(later[0]) if later else []
    return nxt[0] if nxt else None


def _sealed_by_list(batch, record, base, timeout):
    """A batch from before the chain: its record must be in the list of earlier records that the first chained batch carries."""
    older = (WAITING, "Batch %s was committed before lock-in records were chained. It rests on its own timestamp." % batch)
    try:
        raw = _get("%s/data/commit/anchor.json" % base, timeout)
        lst = json.loads(raw)
        first = _next_batch(lst["through"], base, timeout)
        if first is None:
            return older
        head = json.loads(_get("%s/data/commit/%s.json" % (base, first), timeout))
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return older
        return WAITING, "The list of earlier lock-in records could not be read: the site answered %s." % e.code
    except (urllib.error.URLError, OSError, ValueError, KeyError, TypeError) as e:
        return WAITING, "The list of earlier lock-in records could not be read: %s." % e
    anchor = head.get("anchor")
    if not anchor:
        return older
    if anchor.get("sha256") != hashlib.sha256(raw).hexdigest() or (head.get("prev") or {}).get("batch") != lst["through"]:
        return FAILED, "The list of earlier lock-in records does not match the fingerprint that batch %s, the first in the chain, carries." % first
    held = dict((row[0], row[1]) for row in lst.get("files", [])).get(batch)
    if held == hashlib.sha256(record).hexdigest():
        return OK, ("Batch %s is older than the chain. Its lock-in record is in the list of the %s earlier records, and batch %s, "
                    "the first in the chain, carries that list's fingerprint." % (batch, lst.get("n"), first))
    return FAILED, "The list of earlier lock-in records does not hold the fingerprint of batch %s as published now." % batch


def _chain_check(batch, record, base, timeout):
    """Step 6 for one batch: the next batch's lock-in record must carry this record's SHA-256."""
    try:
        nxt = _next_batch(batch, base, timeout)
        if nxt is None:
            return WAITING, "No later batch has sealed the lock-in record of batch %s yet. The next batch is committed within minutes." % batch
        prev = json.loads(_get("%s/data/commit/%s.json" % (base, nxt), timeout)).get("prev")
    except (urllib.error.URLError, OSError, ValueError, KeyError, TypeError) as e:
        return WAITING, "The batch after %s could not be read to check the link: %s." % (batch, e)
    if not prev:
        return _sealed_by_list(batch, record, base, timeout)
    if prev.get("batch") == batch and prev.get("sha256") == hashlib.sha256(record).hexdigest():
        return OK, "The next batch, %s, carries the fingerprint of the lock-in record of batch %s." % (nxt, batch)
    return FAILED, "The next batch, %s, does not carry the fingerprint of the lock-in record of batch %s as published now." % (nxt, batch)


def verify(proof, base_url=SITE, timeout=30, expect=None, timestamp=True, explorer=EXPLORER, chain=True):
    """Check a proof. `proof` is a proof id, a proof link or the proof itself (a dict).

    expect: the result you were given by the API. When set, one more check confirms
    that it is what the proof produces.
    timestamp: False skips the Bitcoin timestamp check, the only one that contacts a
    server other than the site. explorer: the block explorer it asks (an Esplora-style API).
    chain: False skips the check that the next batch carries this batch's fingerprint.

    Returns a Report. `report.ok` is True only when every counted check passed.
    """
    base = base_url.rstrip("/")
    stamped = {}    # batch -> the raw bytes of its lock-in record, for the timestamp check
    if not isinstance(proof, dict):
        proof = fetch_proof(proof, base, timeout)
    checks = []

    def add(name, state, detail):
        checks.append(Check(name, state, detail))

    data = bytes.fromhex(proof["bytes_hex"])
    digest = hashlib.sha256(data).hexdigest()
    same = digest == proof["bytes_sha256"]
    add("bytes", OK if same else FAILED,
        "The random data matches its fingerprint." if same else "The random data does not match its fingerprint.")

    if proof.get("engine") != engine.ENGINE_VERSION:
        add("engine", FAILED, "The proof was made with %s; this library runs %s." % (proof.get("engine"), engine.ENGINE_VERSION))
    else:
        try:
            src = engine.ByteSource(data)
            again = engine.run(proof["spec"], src)
            same = again == proof["result"] and src.used == len(data)
            add("rerun", OK if same else FAILED,
                "Re-running the draw on the same data gives the same result." if same
                else "Re-running the draw on the same data gives a different result.")
        except Exception as e:  # noqa: BLE001
            add("rerun", FAILED, "The draw could not be re-run: %s" % e)

    if expect is not None:
        shaped = shape(proof)
        if shaped is None:
            if str(proof.get("tool", "")).startswith("api-"):
                add("result", FAILED, "The proof does not carry what is needed to rebuild the API answer (a long list is stored as a fingerprint only).")
            else:
                same = expect == proof.get("result")
                add("result", OK if same else FAILED, "The result matches the proof." if same else "The result differs from the proof.")
        else:
            same = shaped == expect
            add("result", OK if same else FAILED,
                "The answer you were given is what the proof produces." if same else "The answer you were given is not what the proof produces.")

    when = _when(proof["time"])
    offset = 0
    for seg in proof.get("segments") or []:
        part = data[offset:offset + seg["length"]]
        offset += seg["length"]
        label = "block %s" % seg["seq"]
        try:
            raw = _get("%s/data/commit/%s.json" % (base, seg["batch"]), timeout)
            commit = json.loads(raw)
            stamped.setdefault(seg["batch"], raw)
        except (urllib.error.URLError, ValueError) as e:
            add("locked in", FAILED, "The published record for %s could not be loaded: %s" % (label, e))
            continue
        entry = next((b for b in commit.get("blocks", []) if b.get("seq") == seg["seq"]), None)
        locked = bool(entry) and entry.get("sha256") == seg["block_sha256"] and _when(commit["time"]) <= when
        add("locked in", OK if locked else FAILED,
            "The fingerprint of %s was published at %s, before the draw at %s." % (label, commit["time"], proof["time"]) if locked
            else "The fingerprint of %s does not match the published one, or was published after the draw." % label)
        try:
            block = _get("%s/data/blocks/%010d.bin" % (base, seg["seq"]), timeout)
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                add("public data", PENDING, "The data of %s is not public yet. It is published once it is used up, usually within 20 minutes." % label)
            else:
                add("public data", FAILED, "The data of %s could not be loaded: %s" % (label, e))
            continue
        except urllib.error.URLError as e:
            add("public data", FAILED, "The data of %s could not be loaded: %s" % (label, e))
            continue
        match = hashlib.sha256(block).hexdigest() == seg["block_sha256"] and block[seg["offset"]:seg["offset"] + seg["length"]] == part
        add("public data", OK if match else FAILED,
            "The published %s holds these bytes at offset %s." % (label, seg["offset"]) if match
            else "The published %s does not hold these bytes at the stated place." % label)
    if offset != len(data):
        add("segments", FAILED, "The proof's segments do not account for all of its bytes.")
    if timestamp:
        for batch, record in stamped.items():
            add("timestamp", *_timestamp_check(batch, record, base, timeout, explorer.rstrip("/")))
    if chain:
        for batch, record in stamped.items():
            add("chain", *_chain_check(batch, record, base, timeout))
    return Report(proof.get("id"), checks)
