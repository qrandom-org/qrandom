# QRandom for developers

[![Tests](https://github.com/qrandom-org/qrandom/actions/workflows/test.yml/badge.svg)](https://github.com/qrandom-org/qrandom/actions/workflows/test.yml)
[![PyPI](https://img.shields.io/pypi/v/qrandom-org)](https://pypi.org/project/qrandom-org/)
[![npm](https://img.shields.io/npm/v/qrandom-org)](https://www.npmjs.com/package/qrandom-org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Everything you need to use the [QRandom](https://www.qrandom.org) API from your own code: random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator.

Every result comes with a **proof**: a public record of the request and the random bytes it used. Anyone can check a proof on their own machine, without trusting the service that issued it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/img/how-it-works-dark.svg">
  <img src=".github/img/how-it-works-light.svg" alt="How a QRandom result is made and checked: photons at a mirror give random bits, the fingerprint of each block is published before use, your result uses the next unused bytes and gets a proof, and anyone can check the proof once the block is published." width="100%">
</picture>

The [quantum page](https://www.qrandom.org/quantum/) shows the live stream and the tests run on it.

## What is in this repository

| | |
|---|---|
| [python](python/) | The official Python library. `pip install qrandom-org`. Python 3.8 or later, no dependencies. |
| [js](js/) | The official JavaScript library, with types. `npm install qrandom-org`. Node 18 or later and browsers, no dependencies. |
| [examples](examples/) | Plain HTTP calls in curl, PowerShell, Python, JavaScript, Go, C#, PHP, Ruby, Java and Rust, a Google Sheets formula, and three small programs: a giveaway draw, a classroom picker and a Discord bot. |
| [mcp](mcp/) | A connector for AI assistants (an MCP server). Claude and other assistants can draw quantum random numbers with your key and hand back the proof link. One file, no dependencies. |
| [sheets](sheets/) | A Google Sheets script that adds a QRandom menu: fill cells with random numbers, shuffle rows and pick winners, each with its proof link. |
| [openapi.yaml](openapi.yaml) | An OpenAPI 3 description of every endpoint, for generating a client in another language or loading into an API tool. |
| [SPEC.md](SPEC.md) | The proof record, the rules that turn bytes into results, and the checking steps, written out so a verifier can be built in any language. |
| [vectors/engine.json](vectors/engine.json) | 200 test cases produced by the code the service runs. Both libraries are tested against them, so they give the same answer for the same bytes. |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version. |

Not using Python or JavaScript? The API is plain HTTPS with JSON answers, so start from the [examples](examples/) or the [API documentation](https://www.qrandom.org/developers/), where you can also try each call in the browser.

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
  [ok] timestamp: The lock-in record of batch 20261221-011954 is in Bitcoin block 981485, mined at 2026-12-24T23:50:10Z.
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
5. The published fingerprints were timestamped in the Bitcoin blockchain, in a block the tool names.

Step 5 is what makes the date in step 3 more than the service's word. Each batch of fingerprints is timestamped in the Bitcoin blockchain with OpenTimestamps. The tool hashes the batch's published record, follows its timestamp proof and compares the end of it with the header of the Bitcoin block, which it reads from a public block explorer (mempool.space). That is the only step that contacts a server other than qrandom.org; `--no-timestamp` (or `timestamp=False` / `timestamp: false` in code) skips it. The [commitments page](https://www.qrandom.org/quantum/commitments/) follows any batch to its transaction and block, and each proof page on the site makes the same comparison in the browser.

A timestamp reaches Bitcoin a few hours after a batch is committed. Until then, or when the block explorer cannot be reached, step 5 reports `waiting`. A waiting step is listed but not counted: it never changes `ok` into something else.

A block is published once the service has finished using it, usually within 20 minutes. Until then step 4 reports `pending`, and the report as a whole is `pending` instead of `ok`.

Checking a proof needs no API key:

```python
from qrandom_org import verify
print(verify("HGMYGWR76R7L"))
```

## What the API can do

| Call | What you get |
|---|---|
| `integers` | Whole numbers in a range, with or without repeats |
| `dice` | Dice rolls written the usual way, such as `2d6` or `1d20+2d6` |
| `coin` | Coin flips |
| `pick` | One or more items from your list |
| `shuffle` | Your list in random order |
| `teams` | Your list split into teams |
| `cards` | Playing cards from one or more decks |
| `sets` | Several sets of numbers, with no repeats inside a set |
| `strings` | Random strings from letters, digits or your own characters |
| `uuids` | Version 4 UUIDs, or time-ordered version 7 |
| `decimals` | Decimal numbers from 0 up to 1 |
| `bytes` | Raw bytes as hex or base64 |
| `gaussian` | Numbers from a normal distribution |
| `seed` | One seed for a random number generator, with a proof to cite |
| `assign` | Participants allocated to study arms, in blocks and by ratio |
| `draws` | Announced draws: a public page with a locked entry list, run at a set time |
| `forms` | Entry forms: people add themselves from a link or a QR code, then the list locks and the draw runs |

These results are public: each gets a proof, and the bytes behind it are published later. For secrets there is a separate `private-bytes` call with no proof and nothing kept; the libraries build passwords, tokens, framework secrets and voucher codes from it on your own machine. A free key allows 1,000 requests a day.

## Links

- API documentation: https://www.qrandom.org/developers/
- How a result is made and checked, step by step: https://www.qrandom.org/how-it-works/
- Where the randomness comes from: https://www.qrandom.org/quantum/
- Setting up the connectors for AI assistants and Google Sheets: https://www.qrandom.org/developers/connectors/
- Found a bug or want something added: [open an issue](https://github.com/qrandom-org/qrandom/issues)
- Questions: info@qrandom.org
- Changes you would like to send: see [CONTRIBUTING.md](CONTRIBUTING.md)
- Security reports: see [SECURITY.md](SECURITY.md)

MIT license.
