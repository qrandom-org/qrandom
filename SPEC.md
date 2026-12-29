# QRandom proofs and the mapping engine

This document says what a QRandom proof contains and how to check one. It is enough to write a verifier in any language. The engine version described here is `qr-engine/1`.

Four implementations live in this repository: [Python](python/src/qrandom_org/), [JavaScript](js/src/), [Go](go/) and [R](r/R/). The file [vectors/engine.json](vectors/engine.json) holds 200 test cases for the engine.

## 1. The idea

1. A hardware quantum random number generator produces bytes. They are cut into **blocks** of 65,536 bytes, each with a number (`seq`).
2. Blocks arrive in **batches**. For each batch the service publishes a **commitment**: the SHA-256 fingerprint of every block in it, the time of publication and the SHA-256 of the commitment file before it. This happens before any byte of the batch can be used.
3. A draw reads bytes from a block, in order, never reusing a byte, and turns them into a result with the fixed rules in section 4.
4. The draw's **proof** records the request, the bytes it used and where they sit.
5. When a block is used up it is **published** in full.

A checker can then confirm that the bytes were fixed before the draw, that the result follows from the bytes, and that the bytes are the ones in the published block.

## 2. Where things are

All addresses are under `https://www.qrandom.org`. None needs a key.

| What | Address |
|---|---|
| A proof | `GET /api/proof?id=<ID>` |
| A batch's commitment | `GET /data/commit/<batch>.json` |
| Its outside timestamp | `GET /data/commit/<batch>.ots` |
| The batches of one day, in order | `GET /data/commit/day/<yyyymmdd>.json` |
| The days that have batches, and the newest batches | `GET /data/commit/recent.json` |
| Every batch | `GET /data/commit/index.json` |
| The fingerprints of the commitments from before the chain | `GET /data/commit/anchor.json` |
| A published block | `GET /data/blocks/<seq, 10 digits, zero padded>.bin` |

A block that is still in use answers 403 or 404. Blocks are published once used up, usually within 20 minutes.

## 3. The proof record

```json
{
  "id": "3PKRKT2OTJBQ",
  "v": 1,
  "engine": "qr-engine/1",
  "time": "2026-12-23T17:38:11.825Z",
  "tool": "wheel",
  "source": "quantum",
  "spec": {"op": "pick", "weights": [1, 1, 1, 1, 1, 1, 1, 1]},
  "labels": ["Ava", "Ben", "Chloe", "Diego", "Emma", "Finn", "Grace", "Hiro"],
  "ctx": {"page": "/wheel/"},
  "result": 2,
  "bytes_hex": "62",
  "bytes_sha256": "3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d",
  "segments": [
    {"seq": 367, "offset": 1, "length": 1, "batch": "20261221-011954",
     "block_sha256": "b1497120c4c4526d52c794a023fce2c45dd06b21e689e93bdb457bcf4678bdd4"}
  ],
  "keep_days": 30
}
```

| Field | Meaning |
|---|---|
| `id` | The proof id. |
| `v` | The record format, `1`. |
| `engine` | The mapping rules used. This document covers `qr-engine/1`. |
| `time` | When the draw ran, UTC, ISO 8601. |
| `tool` | Which tool or API call asked. API calls are `api-` plus the endpoint name. |
| `source` | `quantum` when the bytes came from the device. |
| `spec` | The request in the engine's own form (section 4). |
| `labels` | For a pick, the names shown for each index. Otherwise `null`. |
| `ctx` | Extra settings a tool recorded, such as the list an API call picked from (section 6). May be `null`. |
| `result` | The raw result the engine produced. |
| `bytes_hex` | Every byte the draw used, in order, as hex. |
| `bytes_sha256` | SHA-256 of those bytes. |
| `segments` | Where the bytes sit: one entry per run of bytes inside one block, in order. The lengths add up to the number of bytes. |
| `keep_days` | How long the proof is kept. |

A commitment looks like this (only the fields a checker needs are shown):

```json
{"batch": "20261221-011954", "time": "2026-12-21T01:19:54Z",
 "blocks": [{"seq": 367, "sha256": "b149...bdd4"}]}
```

Newer commitments also carry `prev`, which names the batch before this one and gives the SHA-256 of that batch's commitment file, exactly as published:

```json
"prev": {"batch": "<id of the batch before>", "sha256": "<SHA-256 of that file, 64 hex digits>"}
```

Commitments from before the files were chained, such as the one above, have no `prev`. They are sealed by one list, `/data/commit/anchor.json`:

```json
{"v": 1, "made": "<time>", "through": "<id of the last batch before the chain>", "n": <count>,
 "files": [["<batch id>", "<SHA-256 of that commitment file as published>"], ...]}
```

The first chained commitment carries the list's fingerprint beside its `prev`:

```json
"anchor": {"file": "data/commit/anchor.json", "sha256": "<SHA-256 of the list, 64 hex digits>", "n": <count>, "through": "<same id>"}
```

## 4. The engine, `qr-engine/1`

The engine reads from a stream of bytes. Everything is defined by two primitives.

**`uint(bits)`**: read `ceil(bits / 8)` bytes, read them as one big-endian unsigned number, and keep the low `bits` bits.

**`below(n)`**, for `n >= 1`: a uniform number from `0` to `n - 1`.
- If `n` is 1, the answer is 0 and no bytes are read.
- Otherwise let `bits` be the bit length of `n - 1`. Repeat `uint(bits)` until the value is less than `n`, and return it.

This is rejection sampling: values that are too large are thrown away, never folded back, so there is no modulo bias. Thrown-away bytes still count as used and appear in the proof.

A spec has an `op`:

### `ints`

`{"op": "ints", "lo": L, "hi": H, "count": C, "unique": false}`

`C` numbers, each `L + below(H - L + 1)`.

With `"unique": true`, no number repeats. Imagine the list `L, L+1, ..., H` in positions `0` to `span - 1`. For `i` from `0` to `C - 1`: let `j = i + below(span - i)`, swap positions `i` and `j`, and output the value now at position `i`. Only the swapped positions need storing, so the range may be far larger than memory.

Limits: `|L|` and `|H|` at most 2^50, at most 2^48 values in the range, `C` from 1 to 10,000.

### `pick`

`{"op": "pick", "weights": [w0, w1, ...]}`

Let `r = below(sum of weights)`. The result is the first index whose running total of weights is greater than `r`. With all weights 1 this is a plain uniform pick.

### `dice`

`{"op": "dice", "groups": [[count, sides], ...]}`

For each group in order, `count` values of `1 + below(sides)`. The result is a list of lists, one per group.

### `batch`

`{"op": "batch", "items": [spec, spec, ...]}`

Run each item in order on the same byte stream. The result is the list of the items' results. Items are `ints`, `pick` or `dice`.

### Test vectors

Each entry of [vectors/engine.json](vectors/engine.json) has a `spec`, the `bytes_hex` the engine consumed and the `result`. A correct implementation, given those bytes, returns that result and consumes exactly that many bytes.

## 5. Checking a proof

A proof passes when all of these hold.

1. **Fingerprint.** SHA-256 of the bytes in `bytes_hex` equals `bytes_sha256`.
2. **Re-run.** Running `spec` through the engine on those bytes gives `result`, and consumes every byte, no more and no fewer.
3. **Segments add up.** The `length` values of `segments` sum to the number of bytes. Split the bytes into parts of those lengths, in order.
4. **Locked in.** For each segment, the commitment of its `batch` lists a block with that `seq` whose `sha256` equals the segment's `block_sha256`, and the commitment's `time` is not later than the proof's `time`.
5. **Public data.** For each segment, the published block's SHA-256 equals `block_sha256`, and the bytes from `offset` to `offset + length` of the block equal that segment's part.

If a block is not published yet, step 5 cannot run for it. The proof is then **pending**, not passed: check again later.

**Outside timestamp.** The `time` in a commitment is the service's own. Each commitment file is also timestamped with [OpenTimestamps](https://opentimestamps.org/), which ties the file's SHA-256 to a Bitcoin block. The proof file sits beside the commitment, with `.ots` in place of `.json`. It starts as a calendar server's promise and is replaced by the finished proof a few hours later. A checker that wants a date that does not rest on the service can verify that file against the commitment file with any OpenTimestamps tool, or follow it in a browser on the [commitments page](https://www.qrandom.org/quantum/commitments/). The site's proof pages run it in the browser too: they hash the commitment file, follow the `.ots` proof and compare its end with the Merkle root of the named block, read from a public block explorer. The libraries run it as a step named `timestamp`, in the same way: hash the commitment file as served, read the `.ots` proof (it must start from that hash), and compare the value it reaches at its earliest Bitcoin attestation, byte-reversed and written in hex, with the `merkle_root` of the block at that height. When the proof has no Bitcoin attestation yet, or the block cannot be read, the step is **waiting**: it is reported but not counted, and does not change whether the proof passes. A proof that starts from a different hash, or ends in a value the block does not carry, fails. [vectors/timestamp.json](vectors/timestamp.json) holds one published proof with the values a reader should get from it.

**Sealed by the next batch.** Take the SHA-256 of the batch's commitment file exactly as served, byte for byte. Find the batch committed after it: the next id in that day's list, or the first id of the next day that has batches. That batch's `prev.batch` must be this batch's id and its `prev.sha256` must equal the hash. Anything else fails. If no later batch exists yet, the batch is not sealed yet; if the later batch has no `prev`, the batch is from before the files were chained: see the next paragraph. A batch that is not sealed yet is not counted as passed or failed. The site's proof pages run this in the browser and the libraries run it as a step named `chain`.

**Sealed by the list of earlier batches.** For a batch from before the chain, fetch `/data/commit/anchor.json` and take its SHA-256, byte for byte. Find the batch committed after the list's `through`; its `anchor.sha256` must equal that hash and its `prev.batch` must be `through`. Then the list's entry for the batch must equal the SHA-256 of the batch's commitment file. A mismatch in either fails. Until the list is published the batch stands on its own timestamp and the step is not counted.

A draw that needs no randomness, such as a pick from a list of one, uses no bytes and has no segments. Steps 4 and 5 then have nothing to check.

## 6. From the raw result to an API answer

A proof stores what the engine produced: numbers and indexes. The developer API turns these into its answer by fixed rules. `tool` names the call and `ctx` holds what is needed.

| `tool` | The answer is |
|---|---|
| `api-integers` | `result` as it is. |
| `api-dice` | `{"rolls": result, "total": the sum of every roll}`. |
| `api-coin` | `"heads"` for 1 and `"tails"` for 0. |
| `api-pick`, `api-shuffle` | `ctx.items[i]` for each index `i` in `result`. |
| `api-pick` with `ctx.weights` | See below. |
| `api-strings` | `result` holds indexes into `ctx.chars`. Join each run of `ctx.length` characters into one string. |
| `api-uuids` | Each run of 16 values is one UUID's bytes. Set the version and variant bits: `b[6] = (b[6] & 0x0f) | 0x40`, `b[8] = (b[8] & 0x3f) | 0x80`. |
| `api-decimals` | Each value divided by `10 ^ ctx.places`. |
| `api-bytes` | The values as bytes, written as hex or base64 according to `ctx.format`. |
| `api-teams` | `result` is the list shuffled, as indexes into `ctx.items`. Deal them one at a time to team 1, 2, ... `ctx.teams` and round again. |
| `api-cards` | With `per` = 54 if `ctx.jokers` else 52 and `n = value mod per`: 52 and 53 are `JOKER`; otherwise rank `A 2 3 4 5 6 7 8 9 10 J Q K` at `n mod 13` and suit `S H D C` at `n div 13`. |
| `api-sets` | `result` as it is, each set sorted ascending when `ctx.sort` is true. |
| `api-uuids` with `ctx.format` starting `uuid7` | Each run of 10 values is one UUID's random part. See below. |
| `api-gaussian` | Each pair of values gives one number. See below. |
| `api-seed` | The values are bytes. Read them as one number, first byte first, and shift right by `8 * count - ctx.bits` to drop the extra low bits. The answer is `{"seed": the number in decimal as text, "hex": the number in hex padded to ceil(bits / 4) digits, "bits": ctx.bits}`. |
| `api-assign` | `result` holds one shuffled block per list. See below. |

**Weighted picks.** Each entry holds as many tickets as its weight, in list order, so ticket `t` belongs to the entry whose run of tickets contains `t`. Without `unique`, each value in `result` is a ticket and the answer is its owner. With `unique`, `result` is every ticket in shuffled order; walk it, keep each owner the first time it appears, and take the first `ctx.count` owners.

**Long lists.** When a list is too long to store in the proof, `ctx` holds `items_count` and `items_sha256` in place of `items`: the SHA-256 of the entries joined by line feeds (for a weighted pick, each entry written as `name*weight`). The answer cannot be rebuilt from the proof alone then, but anyone holding the list can confirm it is the one that was used.

**UUID version 7.** With bytes `b[0]` to `b[9]` and `ctx.ms` (the time of the call in milliseconds), the 32 hex digits are: `ctx.ms` as 12 digits, then the bytes `0x70 | (b[0] & 0x0f)`, `b[1]`, `0x80 | (b[2] & 0x3f)`, `b[3]` ... `b[9]`. The answer lists the UUIDs sorted as text, so a batch is in order.

**Gaussian.** The values are 48-bit numbers. For each pair `(a, b)`: `z = sqrt(-2 * ln((a + 1) / 2^48)) * cos(2 * pi * b / 2^48)` (Box-Muller), and the answer is `floor((ctx.mean + ctx.sd * z) * 10^ctx.places + 0.5) / 10^ctx.places`. A library `log` or `cos` can differ in the last bit from one machine to the next, which would change a rounded digit now and then. So both are computed with IEEE 754 double arithmetic only (`+ - * /` and square root), in this fixed order:

- `ln(n / 2^48)` for whole `n` from 1 to 2^48: start with `m = n`, `e = -48`. While `m >= 2`: halve `m`, add 1 to `e`. If `m > 1.4142135623730951`: halve `m`, add 1 to `e`. With `s = (m - 1) / (m + 1)` and `s2 = s * s`, run `acc = acc * s2 + 1 / k` for `k = 25, 23, ... 1` starting from `acc = 0`. The logarithm is `e * 0.6931471805599453 + 2 * s * acc`.
- `cos(2 * pi * b / 2^48)`: `q = b div 2^46`, `t = (b mod 2^46) / 2^46`. If `t > 0.5` then `c = sin((1 - t) * h)` and `s = cos((1 - t) * h)`, else `c = cos(t * h)` and `s = sin(t * h)`, with `h = 1.5707963267948966`. The cosine is `c`, `-s`, `-c` or `s` for `q` = 0, 1, 2, 3.
- `sin(x)` and `cos(x)` for `x` from 0 to pi / 4: with `x2 = x * x`, run `acc = (acc + 1) * (-x2 / (k * (k - 1)))` starting from `acc = 0`, for `k = 19, 17, ... 3` (sine) or `k = 18, 16, ... 2` (cosine). The sine is `x * (acc + 1)`, the cosine `acc + 1`.

[vectors/shape.json](vectors/shape.json) has worked cases, edge values included. The Python, JavaScript, Go and R libraries give the same digits on all of them.

**Assign.** `ctx.arms` names the arms, `ctx.ratio` holds one whole number per arm and `ctx.block` is the block size. The participants are `ctx.items`, or the numbers 1 to `ctx.n`. Write the arm indexes out by ratio (for arms A and B at 2:1: `0, 0, 1`) and repeat that run to fill a block: these are the block's slots. `result` holds one list per block, a shuffle of `0` to `block - 1`. Participant `p` (counting from 0) is in block `p div block` at place `p mod block`, and gets the arm in slot `result[p div block][p mod block]`. A last block that is not full leaves its remaining places unused. The answer is `{"assignments": [[participant, arm], ...], "counts": {arm: how many}}`.

## 7. What a proof does and does not show

A passing proof shows that the result follows, by public rules, from bytes that were fixed and fingerprinted before the draw was requested, and that those bytes are in the published stream. When the batch is sealed, it also shows that the next batch's commitment names this one by its fingerprint. It does not by itself show how the bytes were made. For that, see the [live stream and health tests](https://www.qrandom.org/quantum/) and the [statistical test results](https://www.qrandom.org/quantum/tests/).
