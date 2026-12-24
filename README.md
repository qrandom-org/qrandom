# QRandom client libraries

[![Tests](https://github.com/qrandom-org/qrandom/actions/workflows/test.yml/badge.svg)](https://github.com/qrandom-org/qrandom/actions/workflows/test.yml)
[![PyPI](https://img.shields.io/pypi/v/qrandom-org)](https://pypi.org/project/qrandom-org/)
[![npm](https://img.shields.io/npm/v/qrandom-org)](https://www.npmjs.com/package/qrandom-org)

Official clients for the [QRandom](https://www.qrandom.org) developer API: random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator.

Every result comes with a **proof**: a public record of the request and the random bytes it used. Both libraries can check a proof on your own machine, without trusting the service that issued it.

| Language | Package | Folder |
|---|---|---|
| Python 3.8+ | `pip install qrandom-org` | [python](python/) |
| JavaScript (Node 18+, browsers) | `npm install qrandom-org` | [js](js/) |

Neither package has dependencies.

## Check a proof in one line

Nothing to install and no key needed. Use the id or link of any QRandom result:

```
npx qrandom-org verify HGMYGWR76R7L
```

```
Proof HGMYGWR76R7L: ok
  [ok] bytes: The random data matches its fingerprint.
  [ok] rerun: Re-running the draw on the same data gives the same result.
  [ok] locked in: The fingerprint of block 382 was published at 2026-12-21T01:19:54Z, before the draw at 2026-12-23T22:29:35.647Z.
  [ok] public data: The published block 382 holds these bytes at offset 319.
```

With Python: `pip install qrandom-org`, then `python -m qrandom_org verify HGMYGWR76R7L`.

## A first call

Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab). A key allows 1,000 requests a day.

```python
from qrandom_org import QRandom

q = QRandom("YOUR_KEY")
draw = q.integers(1, 100, count=5)
print(draw.result)       # [42, 7, 93, 18, 61]
print(draw.proof_url)    # a page anyone can open to check it
print(draw.verify())     # checks it here, on your machine
```

```js
import { QRandom } from 'qrandom-org';

const q = new QRandom({ apiKey: 'YOUR_KEY' });
const draw = await q.integers(1, 100, { count: 5 });
console.log(draw.result);
console.log(String(await draw.verify()));
```

## What checking a proof means

1. The random bytes in the proof still match their fingerprint (SHA-256).
2. Re-running the mapping code on those bytes gives the same result. The mapping code is in this repository: [python](python/src/qrandom_org/engine.py), [js](js/src/engine.js).
3. The block of random data those bytes came from had its fingerprint published before the draw ran, so it could not have been chosen afterwards.
4. The published block holds those bytes at the place the proof says.

A block is published once the service has finished using it, usually within 20 minutes. Until then step 4 reports `pending`, and the report as a whole is `pending` instead of `ok`.

Checking a proof needs no API key:

```python
from qrandom_org import verify
print(verify("HGMYGWR76R7L"))
```

## What else is here

| | |
|---|---|
| [SPEC.md](SPEC.md) | The proof record, the mapping rules and the checking steps, written out so a verifier can be built in any language. |
| [vectors/engine.json](vectors/engine.json) | 200 test cases produced by the code the service runs. Both libraries are tested against them, so they give the same answer for the same bytes. |
| [openapi.yaml](openapi.yaml) | An OpenAPI 3 description of every endpoint, for generating a client in another language. |
| [examples](examples/) | Plain HTTP calls in eleven languages and tools, and three small programs: a giveaway draw, a classroom picker and a Discord bot. |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version. |

## Links

- API documentation: https://www.qrandom.org/developers/
- Where the randomness comes from: https://www.qrandom.org/quantum/
- Questions: info@qrandom.org
- Security reports: see [SECURITY.md](SECURITY.md)

MIT license.
