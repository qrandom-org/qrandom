# QRandom client libraries

Official clients for the [QRandom](https://www.qrandom.org) developer API: random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator.

Every result comes with a **proof**: a public record of the request and the random bytes it used. Both libraries can check a proof on your own machine, without trusting the service that issued it.

| Language | Package | Folder |
|---|---|---|
| Python 3.8+ | `pip install qrandom-org` | [python](python/) |
| JavaScript (Node 18+, browsers) | `npm install qrandom-org` | [js](js/) |

Neither package has dependencies.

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

## The mapping engine

[vectors/engine.json](vectors/engine.json) holds 200 test cases produced by the code the service runs. Both libraries are tested against it, so they give the same answer for the same bytes.

## Links

- API documentation: https://www.qrandom.org/developers/
- Where the randomness comes from: https://www.qrandom.org/quantum/
- Questions: info@qrandom.org

MIT license.
