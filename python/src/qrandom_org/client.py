"""Client for the QRandom developer API (https://www.qrandom.org/developers/)."""
import json
import os
import urllib.error
import urllib.parse
import urllib.request

from . import verify as _verify

SITE = "https://www.qrandom.org"
USER_AGENT = "qrandom-org-python"


class QRandomError(Exception):
    """The API refused a request. `status` is the HTTP status, 0 when the service could not be reached."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


class Draw:
    """One answer from the API.

    result     the values you asked for
    source     "quantum" when the bytes came from the quantum device
    time       when the draw ran (UTC, ISO 8601)
    proof_id   the id of the public proof, None for private bytes
    proof_url  a page anyone can open to check the result
    """

    def __init__(self, data, client):
        proof = data.get("proof") or {}
        self.result = data.get("result")
        self.source = data.get("source")
        self.time = data.get("time")
        self.proof_id = proof.get("id")
        self.proof_url = proof.get("url")
        self.private = bool(data.get("private"))
        self.raw = data
        self._client = client

    def proof(self):
        """The full proof record, downloaded from the site."""
        if not self.proof_id:
            raise QRandomError(0, "private bytes have no proof")
        return self._client.proof(self.proof_id)

    def verify(self):
        """Check this result against its proof. See qrandom_org.verify()."""
        if not self.proof_id:
            raise QRandomError(0, "private bytes have no proof")
        return _verify.verify(self.proof_id, self._client.base_url, self._client.timeout, expect=self.result)

    def __repr__(self):
        return "Draw(result=%r, proof_id=%r)" % (self.result, self.proof_id)


def _items(items):
    items = [str(x).strip() for x in items]
    if not items or any(not x or "\n" in x for x in items):
        raise ValueError("items must be non-empty text without line breaks")
    return "\n".join(items) + "\n"      # the line break form is the one that lets entries hold commas and bars


class QRandom:
    """A QRandom API client.

    api_key   your key from https://www.qrandom.org/account/ (API keys tab). Defaults to the
              QRANDOM_KEY environment variable.
    base_url  the site to call; only change it for testing.
    timeout   seconds to wait for an answer.

    Every method except private_bytes() returns a Draw whose result has a public proof.
    After each call, `limit` and `remaining` hold the day's allowance from the response.
    """

    def __init__(self, api_key=None, base_url=SITE, timeout=30):
        self.api_key = api_key or os.environ.get("QRANDOM_KEY") or ""
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.limit = None
        self.remaining = None

    # ---- transport
    def _get(self, what, params):
        if not self.api_key:
            raise QRandomError(0, "no API key: pass api_key or set QRANDOM_KEY")
        clean = {}
        for k, v in params.items():
            if v is None:
                continue
            clean[k] = ("true" if v else "false") if isinstance(v, bool) else str(v)
        url = "%s/api/v1/%s" % (self.base_url, what)
        if clean:
            url += "?" + urllib.parse.urlencode(clean)
        req = urllib.request.Request(url, headers={"x-api-key": self.api_key, "user-agent": USER_AGENT, "accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                self._limits(r.headers)
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            self._limits(e.headers)
            body = e.read()
            try:
                message = json.loads(body).get("error") or ""
            except ValueError:
                message = ""
            raise QRandomError(e.code, message or "the API answered %s" % e.code) from None
        except urllib.error.URLError as e:
            raise QRandomError(0, "could not reach the API: %s" % e.reason) from None

    def _limits(self, headers):
        for attr, name in (("limit", "x-ratelimit-limit"), ("remaining", "x-ratelimit-remaining")):
            v = headers.get(name) if headers else None
            if v is not None and str(v).isdigit():
                setattr(self, attr, int(v))

    def _draw(self, what, **params):
        return Draw(self._get(what, params), self)

    # ---- draws with a proof
    def integers(self, min, max, count=1, unique=False):  # noqa: A002
        """Whole numbers from min to max, both included. unique=True means no repeats."""
        return self._draw("integers", min=min, max=max, count=count, unique=unique)

    def dice(self, roll="1d6"):
        """Dice in the usual notation: "2d6", "1d20+2d6". The result has the rolls and their total."""
        return self._draw("dice", roll=roll)

    def coin(self, count=1):
        """Coin flips: a list of "heads" and "tails"."""
        return self._draw("coin", count=count)

    def pick(self, items, count=1, unique=True):
        """Pick from a list. Write "Ann*3" to give an entry three chances."""
        return self._draw("pick", items=_items(items), count=count, unique=unique)

    def shuffle(self, items):
        """The whole list in random order."""
        return self._draw("shuffle", items=_items(items))

    def strings(self, length=16, count=1, chars=None, digits=True, upper=True, lower=True):
        """Random text. Give your own character set in chars, or switch the built-in sets on and off."""
        if chars:
            return self._draw("strings", length=length, count=count, chars=chars)
        return self._draw("strings", length=length, count=count, digits=digits, upper=upper, lower=lower)

    def uuids(self, count=1):
        """Version 4 UUIDs."""
        return self._draw("uuids", count=count)

    def decimals(self, count=1, places=6):
        """Numbers from 0 up to, but not including, 1, with the given number of decimal places."""
        return self._draw("decimals", count=count, places=places)

    def bytes(self, count=32, format="hex"):  # noqa: A002
        """Public random bytes, as hex or base64 text. They are published in the proof: not for secrets."""
        return self._draw("bytes", count=count, format=format)

    def teams(self, items, teams=None, size=None):
        """Split a list into teams. Give either how many teams, or how many people per team."""
        return self._draw("teams", items=_items(items), teams=teams, size=size)

    def cards(self, count=1, decks=1, jokers=False):
        """Playing cards without replacement, like "QH" and "10S"."""
        return self._draw("cards", count=count, decks=decks, jokers=jokers)

    def sets(self, min, max, pick, sets=1, sort=False):  # noqa: A002
        """Several sets of numbers, no repeats inside a set: lottery-style lines."""
        return self._draw("sets", min=min, max=max, pick=pick, sets=sets, sort=sort)

    # ---- no proof
    def private_bytes(self, count=32, format="hex"):  # noqa: A002
        """Bytes for secrets: never stored, never published, no proof.

        Mix them with randomness from your own machine before using them as a key.
        """
        return self._draw("private-bytes", count=count, format=format)

    def usage(self):
        """Today's allowance: limit, used, left, day and reset time. Does not count as a request."""
        return self._get("usage", {})

    # ---- proofs
    def proof(self, proof_id):
        """Download a proof by id. Works without an API key."""
        return _verify.fetch_proof(proof_id, self.base_url, self.timeout)

    def verify(self, proof, expect=None, timestamp=True, explorer=_verify.EXPLORER):
        """Check a proof (an id, a link or the proof itself). See qrandom_org.verify()."""
        return _verify.verify(proof, self.base_url, self.timeout, expect=expect, timestamp=timestamp, explorer=explorer)
