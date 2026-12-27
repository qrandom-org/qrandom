# qrandom-org

Official Python client for [QRandom](https://www.qrandom.org): random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator. Every result comes with a proof that you can check on your own machine.

It also runs giveaways: [announced draws](#announced-draws) with a public page and a locked entry list, and [entry forms](#entry-forms) where people add themselves from a link or a QR code.

No dependencies. Python 3.8 or later.

```
pip install qrandom-org
```

## Quick start

Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab). A key allows 1,000 requests a day.

```python
from qrandom_org import QRandom

q = QRandom("YOUR_KEY")          # or set the QRANDOM_KEY environment variable

draw = q.integers(1, 100, count=5)
print(draw.result)               # [42, 7, 93, 18, 61]
print(draw.proof_url)            # a page anyone can open to check it
```

## Methods

Each of these returns a `Draw` with `result`, `source`, `time`, `proof_id` and `proof_url`.

| Method | Result |
|---|---|
| `integers(min, max, count=1, unique=False)` | whole numbers, both ends included |
| `dice(roll="1d6")` | `{"rolls": [[3, 5]], "total": 8}` for `"2d6"`; groups join with `+` |
| `coin(count=1)` | `["heads", "tails"]` |
| `pick(items, count=1, unique=True)` | entries from your list; `"Ann*3"` gives Ann three chances |
| `shuffle(items)` | the whole list in random order |
| `strings(length=16, count=1, chars=None, digits=True, upper=True, lower=True)` | random text |
| `uuids(count=1, version=4)` | UUIDs; `version=7` gives time-ordered ones, sorted |
| `decimals(count=1, places=6)` | numbers from 0 up to, not including, 1 |
| `bytes(count=32, format="hex")` | public bytes as hex or base64 text |
| `teams(items, teams=None, size=None)` | `{"teams": [[...], [...]]}` |
| `cards(count=1, decks=1, jokers=False)` | `["QH", "10S"]`, no card twice |
| `sets(min, max, pick, sets=1, sort=False)` | lottery-style lines of numbers |
| `gaussian(count=1, mean=0.0, sd=1.0, places=6)` | numbers from a normal distribution |
| `seed(bits=32)` | `{"seed": "4000420895", "hex": "ee71941f", "bits": 32}`: a seed with a proof to cite |
| `assign(items=None, n=None, arms=None, ratio=None, block=None)` | `{"assignments": [[1, "Control"], ...], "counts": {...}}` |

Two more calls:

- `private_bytes(count=32, format="hex")` returns bytes for secrets. They are never stored or published and have no proof. Mix them with randomness from your own machine before using them as a key.
- `usage()` returns today's allowance and does not count as a request. After any call, `q.limit` and `q.remaining` hold the numbers from the response.

The results of `bytes()` are published in the proof. Use `private_bytes()` for anything secret.

## A seed and a study allocation you can cite

```python
seed = q.seed(31)                       # 31 bits fits R's set.seed() and Stata's set seed
print(int(seed.result["seed"]), seed.proof_url)

plan = q.assign(n=60, arms=["Drug", "Placebo"], ratio="2:1", block=6)
for participant, arm in plan.result["assignments"]:
    print(participant, arm)
print(plan.proof_url)                   # the dated public record of the allocation
```

`assign()` uses permuted blocks: inside every block each arm appears in its ratio share, in a random order. Leave `block` out to put everyone in one block.

## Announced draws

An announced draw is a giveaway or raffle with its own public page: the entry list is locked and fingerprinted when the draw is made, the page counts down, the draw runs by itself at its time, and anyone with the link can check the result.

```python
draw = q.create_draw("Spring giveaway", ["Ann Lee", "Ben Ortiz", "Cara Singh"],
                     winners=1, backups=1, draw_at="2027-01-15T18:00:00Z")
print(draw["url"])                      # the page to share with entrants

later = q.get_draw(draw["id"])
print(later["status"], later["winners"], later["proof"])
```

| Method | Result |
|---|---|
| `create_draw(title, entries, winners=1, backups=0, draw_at=None, prizes=None, mix=None, show=True, tickets=False, once=False, listed=False)` | the draw as a dict: `id`, `url`, `status`, `winners`, `backups`, `proof` and more |
| `get_draw(draw_id)` | one draw; `winners` holds the names once it has run |
| `draws()` | your draws, newest first |
| `delete_draw(draw_id)` | deletes a draw; its page keeps a short note that it existed |
| `replace_winner(draw_id, place=1, reason="Did not claim the prize in time")` | replaces a winner with the next unused backup. `reason` is required, 3 to 140 characters. The page keeps the first result and shows the reason |
| `list_draw(draw_id)` | puts the draw on the public draws page, for good |

Once a draw has run, `draw["certificate"]` opens its printable certificate, and `draw["pictures"]` links four images: `card` (the winners), and `qr`, `wide` and `tall`, which carry a QR code to the draw page.

Leave `draw_at` out to draw at once. A draw set at least two minutes ahead mixes in a public random value that does not exist yet (`mix`), so not even QRandom can know the result early. `show=False` keeps the entry list off the public page. A draw is unlisted unless you pass `listed=True`, which puts it on the public draws page for good. Entrants can see when the same entries were used in more than one draw, and how many draws a host has made, cancelled and deleted. An account can set up 20 draws and entry forms a day through the API and keep 100 draws.

### Entry forms

An entry form is a page where people enter the draw themselves, from a link or a QR code. At the closing time it shuts by itself and its entries become the locked list of an announced draw.

```python
form = q.create_form("Spring fair raffle", "2027-01-15T18:00:00Z", winners=2, backups=1)
print(form["url"])                      # where people enter
print(form["pictures"]["tall"])         # a 1080 x 1920 picture with the QR code, to post or print

later = q.get_form(form["id"])
print(later["entry_count"], later["draw"])   # draw holds the id and page once entries close
```

| Method | Result |
|---|---|
| `create_form(title, closes_at, winners=1, backups=0, draw_at=None, label=None, prizes=None, mix=None, show=True, listed=False, confirm_email=False)` | the form as a dict: `id`, `url`, `status`, `pictures` (`qr`, `wide`, `tall`) and more |
| `get_form(form_id)` | one form, with its entries; your own forms give a `key` for each entry |
| `forms()` | your forms, newest first |
| `remove_entry(form_id, key)` | removes one entry from an open form |
| `cancel_form(form_id)` | cancels an open form: entries deleted, no draw |

The draw runs ten minutes after closing unless you pass `draw_at`. No call adds or edits an entry: entrants add themselves, and the host can only remove one. Each entrant gets a receipt whose link later says what became of the entry. With `confirm_email=True` entrants confirm with a code sent by email, one entry per address; the addresses are never public, and your own draw then returns `winner_emails` and `backup_emails`. Forms count toward the same 20 a day as draws; an account can keep 20 forms, with up to 5,000 entries each.

## Secrets, built on your machine

These four build a secret locally and return plain text, not a `Draw`. Each makes one `private_bytes()` request, mixes the answer with randomness from your own operating system (HMAC-SHA256) and builds the secret from the mix. The secret itself is never sent anywhere, and there is no proof.

| Method | Result |
|---|---|
| `password(length=20, lower=True, upper=True, digits=True, symbols=True, exclude="")` | a password with at least one character of every kind switched on |
| `token(nbytes=32, format="hex", prefix="")` | an API token: `hex`, `base64url` or `base62`, with a prefix such as `"sk_"` |
| `secret_key(kind="django")` | a framework secret: `django`, `flask`, `rails`, `laravel`, `symfony`, `express`, `nextauth`, `jwt256`, `jwt384`, `jwt512` |
| `codes(count=10, length=12, group=4, chars="safe", prefix="")` | voucher codes, no two the same; `safe` leaves out look-alike characters |

```python
print(q.password(24))
print(q.token(prefix="sk_live_"))
print("SECRET_KEY='%s'" % q.secret_key("django"))
```

## Checking a proof

```python
report = draw.verify()
print(report.ok)       # True when every check passed
print(report)
```

```
Proof HGMYGWR76R7L: ok
  [ok] bytes: The random data matches its fingerprint.
  [ok] rerun: Re-running the draw on the same data gives the same result.
  [ok] result: The answer you were given is what the proof produces.
  [ok] locked in: The fingerprint of block 382 was published at 2026-12-21T01:19:54Z, before the draw at 2026-12-23T22:29:35.647Z.
  [ok] public data: The published block 382 holds these bytes at offset 319.
  [ok] timestamp: The lock-in record of batch 20261221-011954 is in Bitcoin block 981485, mined at 2026-12-24T23:50:10Z.
  [ok] chain: Batch 20261221-011954 is older than the chain. Its lock-in record is in the list of the 5986 earlier records, and batch 20261227-204402, the first in the chain, carries that list's fingerprint.
```

`report.state` is `"ok"`, `"pending"` or `"failed"`. It is `"pending"` while the block of random data behind a fresh result is still in use; it becomes public once used up, usually within 20 minutes, and the same call then returns `"ok"`.

The `timestamp` line is the Bitcoin timestamp of the published fingerprints, which makes the lock-in date more than the service's word. To check it the library reads one block header from a public block explorer (mempool.space), the only request that goes anywhere but qrandom.org. While a timestamp has not reached Bitcoin yet (a few hours after a batch is committed), or the explorer cannot be reached, that check is `"waiting"`: listed, but not counted, so it never changes the state. `verify(id, timestamp=False)` skips it, and so does `--no-timestamp` on the command line.

The `chain` line checks that the batch committed next carries the fingerprint of this batch's record, so the record cannot be changed or removed without the next one failing to match. It reads only files on qrandom.org. It passes once a later batch seals the record. A batch committed before the records were chained cannot carry a link, so the check looks its record up in one list that holds the fingerprint of every such record; the first chained batch carries the fingerprint of that list. For the newest batch it reports `waiting`, and is not counted, until another batch follows. `chain=False` skips it.

To check any proof by its id or link, with no API key:

```python
from qrandom_org import verify
report = verify("https://www.qrandom.org/r/HGMYGWR76R7L")
```

The checks run on your machine. The mapping code that turns bytes into results is in [engine.py](https://github.com/qrandom-org/qrandom/blob/main/python/src/qrandom_org/engine.py), about 80 lines.

## From the command line

```
python -m qrandom_org verify HGMYGWR76R7L
```

The package also installs this as the `qrandom-org` command. It prints the report above and exits with 0 when every check passed, 1 when one failed and 2 when the random data is not public yet. Add `--json` for a machine-readable report, or use `proof` in place of `verify` to print the proof record. No API key is needed.

## Errors

A refused request raises `QRandomError`. `e.status` is the HTTP status (`401` for a bad key, `400` for a bad request, `429` when the daily limit is reached) and `0` when the service could not be reached.

```python
from qrandom_org import QRandomError

try:
    q.integers(5, 1)
except QRandomError as e:
    print(e.status, e)
```

## Notes

- Lists go in the web address, so very long lists can be refused for size. A few hundred short entries is fine.
- Entries may contain commas and bars. They may not contain line breaks.
- An announced draw sends its entries in the request body, so it takes up to 10,000 of them.

Full API documentation: https://www.qrandom.org/developers/

How proofs work, in full: [SPEC.md](https://github.com/qrandom-org/qrandom/blob/main/SPEC.md)

MIT license.
