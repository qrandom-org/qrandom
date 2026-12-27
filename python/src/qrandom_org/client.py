"""Client for the QRandom developer API. Documentation: https://www.qrandom.org/developers/"""
import hashlib
import json
import os
import urllib.error
import urllib.parse
import urllib.request

from . import local as _local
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
        return self._send("GET", url)

    def _send(self, method, url, body=None):
        if not self.api_key:
            raise QRandomError(0, "no API key: pass api_key or set QRANDOM_KEY")
        headers = {"x-api-key": self.api_key, "user-agent": USER_AGENT, "accept": "application/json"}
        data = None
        if body is not None:
            data, headers["content-type"] = json.dumps(body).encode(), "application/json"
            headers["x-amz-content-sha256"] = hashlib.sha256(data).hexdigest()      # the site's CDN only passes a body that carries its fingerprint
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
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

    def uuids(self, count=1, version=4):
        """UUIDs. version=7 gives time-ordered ones (RFC 9562), sorted; the default is version 4."""
        return self._draw("uuids", count=count, version=version)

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

    def gaussian(self, count=1, mean=0.0, sd=1.0, places=6):
        """Numbers from a normal distribution with the given mean and standard deviation."""
        return self._draw("gaussian", count=count, mean=mean, sd=sd, places=places)

    def seed(self, bits=32):
        """One seed for a random number generator, with a proof to cite. The result holds the seed
        as decimal text ("seed"), as hex ("hex") and its size ("bits"). R and Stata take 31 bits."""
        return self._draw("seed", bits=bits)

    def assign(self, items=None, n=None, arms=None, ratio=None, block=None):
        """Random assignment to study arms. Give the participants as items, or n to number them 1 to n.

        arms   names of the arms; default Treatment and Control.
        ratio  allocation ratio, one number per arm: "2:1" or [2, 1].
        block  block size, a multiple of the ratio numbers added up. Left out: one block for everyone.
        """
        if isinstance(ratio, (list, tuple)):
            ratio = ":".join(str(int(w)) for w in ratio)
        return self._draw("assign", items=_items(items) if items is not None else None, n=n,
                          arms=_items(arms) if arms is not None else None, ratio=ratio, block=block)

    # ---- announced draws: a public page, entries locked, run at a set time
    def create_draw(self, title, entries, winners=1, backups=0, draw_at=None, prizes=None, mix=None, show=True, tickets=False, once=False, listed=False):
        """Set up an announced draw and get its public page. Returns the draw as a dict: id, url, status,
        winners (names, once drawn), backups, proof and more.

        entries  the entry list. It is locked and fingerprinted the moment the draw is made.
        draw_at  when to draw: a datetime or ISO text, in UTC unless it carries an offset. Left out, the draw runs now.
        mix      mix in a public random value that does not exist yet (drand). On by default for a draw set
                 at least two minutes ahead; then not even QRandom can know the result early.
        show     False keeps the entry list off the public page; winners are always shown.
        tickets  True reads "Ann*3" as three tickets for Ann. once: nobody wins twice.
        listed   True puts the draw on the public draws page. This cannot be undone. Left out, only people with the link find it.
        """
        body = {"title": title, "entries": [str(x) for x in entries], "winners": winners, "backups": backups, "show": show}
        if draw_at is not None:
            body["draw_at"] = draw_at.isoformat() if hasattr(draw_at, "isoformat") else str(draw_at)
        if prizes:
            body["prizes"] = list(prizes)
        if mix is not None:
            body["mix"] = bool(mix)
        if tickets:
            body["tickets"] = True
        if once:
            body["once"] = True
        if listed:
            body["listed"] = True
        return self._send("POST", "%s/api/v1/draws" % self.base_url, body)

    def get_draw(self, draw_id):
        """An announced draw by id: its status, and the winners once it has run."""
        return self._send("GET", "%s/api/v1/draws/%s" % (self.base_url, urllib.parse.quote(str(draw_id).strip().rstrip("/").split("/")[-1])))

    def draws(self):
        """Your announced draws, newest first."""
        return self._send("GET", "%s/api/v1/draws" % self.base_url)["draws"]

    def delete_draw(self, draw_id):
        """Delete an announced draw. Its page then shows a short note that it existed and was deleted."""
        return self._send("DELETE", "%s/api/v1/draws/%s" % (self.base_url, urllib.parse.quote(str(draw_id).strip().rstrip("/").split("/")[-1])))

    def replace_winner(self, draw_id, place=1, reason=None):
        """Replace a winner: the next unused backup takes that place (1 is the first winner).

        reason is required, 3 to 140 characters, such as "Did not claim the prize in time". The draw's page keeps
        the first result, struck through, with the time and your reason.
        """
        if not reason or not str(reason).strip():
            raise ValueError("replace_winner needs a reason of 3 to 140 characters; the draw's page shows it")
        body = {"place": int(place), "reason": str(reason)}
        return self._send("POST", "%s/api/v1/draws/%s/replace-winner" % (self.base_url, self._one_id(draw_id)), body)

    def list_draw(self, draw_id):
        """Put a draw on the public draws page. This cannot be undone."""
        return self._send("POST", "%s/api/v1/draws/%s/list" % (self.base_url, self._one_id(draw_id)), {})

    @staticmethod
    def _one_id(value):
        text = str(value).strip().rstrip("/")
        return urllib.parse.quote(text.split("f=")[-1] if "f=" in text else text.split("/")[-1].split("#")[0])

    # ---- entry forms: people add themselves from a link or a QR code until the closing time
    def create_form(self, title, closes_at, winners=1, backups=0, draw_at=None, label=None, prizes=None, mix=None, show=True, listed=False, confirm_email=False):
        """Open an entry form and return it as a dict: id, url (the page people enter on), pictures (qr, wide, tall), status and more.

        closes_at  when entries close: an ISO time or a datetime, a few minutes to three months ahead. The form then shuts by
                   itself and its entries, in the order they arrived, become the locked list of an announced draw.
        draw_at    when that draw runs: the closing time itself, or one minute to 30 days after it. Left out, ten minutes after.
        label      the words above the entry box, such as "Your name".
        mix        False turns off mixing in a public random value (on by default when the draw is at least a minute after closing).
        show       False keeps the entry list off the public pages. listed True puts the draw on the public draws page.

        confirm_email  True asks each entrant for an email address and sends it a code to finish the entry; an address
                   enters once. Addresses are never public. After the draw, get_draw() gives you winner_emails and backup_emails.

        Nothing in the API adds or edits an entry: entrants add themselves, and you can only remove one (remove_entry).
        Each entrant gets a receipt whose link later says what became of the entry.
        """
        iso = lambda t: t.isoformat() if hasattr(t, "isoformat") else str(t)
        body = {"title": title, "closes_at": iso(closes_at), "winners": int(winners), "backups": int(backups), "show": bool(show)}
        if draw_at is not None:
            body["draw_at"] = iso(draw_at)
        if label:
            body["label"] = str(label)
        if prizes:
            body["prizes"] = list(prizes)
        if mix is not None:
            body["mix"] = bool(mix)
        if listed:
            body["listed"] = True
        if confirm_email:
            body["confirm_email"] = True
        return self._send("POST", "%s/api/v1/forms" % self.base_url, body)

    def get_form(self, form_id):
        """An entry form by id: its status and count, the entries (with a key each when it is yours), and its draw once closed."""
        return self._send("GET", "%s/api/v1/forms/%s" % (self.base_url, self._one_id(form_id)))

    def forms(self):
        """Your entry forms, newest first."""
        return self._send("GET", "%s/api/v1/forms" % self.base_url)["forms"]

    def cancel_form(self, form_id):
        """Cancel an open entry form: its entries are deleted and no draw runs. On a closed form, removes it from your list."""
        return self._send("DELETE", "%s/api/v1/forms/%s" % (self.base_url, self._one_id(form_id)))

    def remove_entry(self, form_id, key):
        """Remove one entry from an open form, by the key get_form gives for it."""
        return self._send("DELETE", "%s/api/v1/forms/%s/entries/%s" % (self.base_url, self._one_id(form_id), urllib.parse.quote(str(key))))

    # ---- secrets, built on this machine (see qrandom_org.local). Nothing made here is sent anywhere.
    def _mixer(self):
        return _local.Mixer(bytes.fromhex(self.private_bytes(64).result))

    def password(self, length=20, lower=True, upper=True, digits=True, symbols=True, exclude=""):
        """A password with at least one character of every kind switched on. One API request."""
        return _local.password(self._mixer(), length, lower, upper, digits, symbols, exclude)

    def token(self, nbytes=32, format="hex", prefix=""):  # noqa: A002
        """An API token or session secret: hex, base64url or base62, with an optional prefix such as "sk_"."""
        return _local.token(self._mixer(), nbytes, format, prefix)

    def secret_key(self, kind="django"):
        """A framework secret in the form the framework expects: django, flask, rails, laravel,
        symfony, express, nextauth, jwt256, jwt384 or jwt512."""
        return _local.secret_key(self._mixer(), kind)

    def codes(self, count=10, length=12, group=4, chars="safe", prefix=""):
        """Voucher or coupon codes, no two the same. chars: safe (no look-alikes), alnum, letters,
        digits, or your own characters."""
        return _local.codes(self._mixer(), count, length, group, chars, prefix)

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

    def verify(self, proof, expect=None, timestamp=True, explorer=_verify.EXPLORER, chain=True):
        """Check a proof (an id, a link or the proof itself). See qrandom_org.verify()."""
        return _verify.verify(proof, self.base_url, self.timeout, expect=expect, timestamp=timestamp, explorer=explorer, chain=chain)
