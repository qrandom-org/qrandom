# qrandom-org

Official Python client for [QRandom](https://www.qrandom.org): random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator. Every result comes with a proof that you can check on your own machine.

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
| `uuids(count=1)` | version 4 UUIDs |
| `decimals(count=1, places=6)` | numbers from 0 up to, not including, 1 |
| `bytes(count=32, format="hex")` | public bytes as hex or base64 text |
| `teams(items, teams=None, size=None)` | `{"teams": [[...], [...]]}` |
| `cards(count=1, decks=1, jokers=False)` | `["QH", "10S"]`, no card twice |
| `sets(min, max, pick, sets=1, sort=False)` | lottery-style lines of numbers |

Two more calls:

- `private_bytes(count=32, format="hex")` returns bytes for secrets. They are never stored or published and have no proof. Mix them with randomness from your own machine before using them as a key.
- `usage()` returns today's allowance and does not count as a request. After any call, `q.limit` and `q.remaining` hold the numbers from the response.

The results of `bytes()` are published in the proof. Use `private_bytes()` for anything secret.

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
```

`report.state` is `"ok"`, `"pending"` or `"failed"`. It is `"pending"` while the block of random data behind a fresh result is still in use; it becomes public once used up, usually within 20 minutes, and the same call then returns `"ok"`.

The last line is the Bitcoin timestamp of the published fingerprints, which makes the lock-in date more than the service's word. To check it the library reads one block header from a public block explorer (mempool.space), the only request that goes anywhere but qrandom.org. While a timestamp has not reached Bitcoin yet (a few hours after a batch is committed), or the explorer cannot be reached, that check is `"waiting"`: listed, but not counted, so it never changes the state. `verify(id, timestamp=False)` skips it, and so does `--no-timestamp` on the command line.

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

Full API documentation: https://www.qrandom.org/developers/

How proofs work, in full: [SPEC.md](https://github.com/qrandom-org/qrandom/blob/main/SPEC.md)

MIT license.
