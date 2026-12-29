# QRandom for R

Official R client for [QRandom](https://www.qrandom.org): random numbers, samples, shuffles, seeds and study allocations drawn from a quantum random number generator. Every result comes with a **proof**, a public record of the request and the random bytes it used, and this package can check a proof on your own machine.

R 4.0 or later. The package is named `qrandomorg` and uses three others: `curl`, `jsonlite` and `openssl`.

```r
# install.packages("remotes")
remotes::install_github("qrandom-org/qrandom", subdir = "r")
```

## For research

Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab) and put it in the `QRANDOM_KEY` environment variable. A key allows 1,000 requests a day.

**A seed you can cite.** `qr_set_seed()` draws a 31-bit seed, passes it to `set.seed()` and tells you the proof link, so a methods section can state where the seed came from.

```r
library(qrandomorg)

s <- qr_set_seed()
#> Seed 994854883 set. Proof to cite: https://www.qrandom.org/r/<proof id>
s$result$seed
```

**Random assignment.** `qr_assign()` allocates participants to study arms in permuted blocks and by ratio. The allocation has a proof, so anyone can confirm it was not chosen by hand.

```r
a <- qr_assign(n = 60, arms = c("Drug", "Placebo"), ratio = c(2, 1), block = 6)
head(a$result$assignments)   # a data frame: participant, arm
a$result$counts
a$proof_url
```

**A random sample.** `qr_pick()` draws a simple random sample from a list, and `qr_integers()` with `unique = TRUE` draws row numbers without repeats.

```r
qr_pick(c("Ann", "Ben", "Cara", "Dev", "Eli"), count = 3)$result
qr_integers(1, 5000, count = 200, unique = TRUE)$result
```

What a proof shows is that the result follows, by public rules, from random bytes that were fixed and fingerprinted before the request was made. It does not make the numbers more random than another good generator would. It lets someone else check them.

## Check a proof

No key needed. Use the id or link of any QRandom result:

```r
qr_verify("HGMYGWR76R7L")
```

```
Proof HGMYGWR76R7L: ok
  [ok] bytes: The random data matches its fingerprint.
  [ok] rerun: Re-running the draw on the same data gives the same result.
  [ok] locked in: The fingerprint of block 382 was published at 2026-12-21T01:19:54Z, before the draw at 2026-12-23T22:29:35.647Z.
  [ok] public data: The published block 382 holds these bytes at offset 319.
  [ok] timestamp: The lock-in record of batch 20261221-011954 is in Bitcoin block 981485, mined at 2026-12-24T23:50:10Z.
  [ok] chain: Batch 20261221-011954 is older than the chain. Its lock-in record is in the list of the 5986 earlier records, and batch 20261227-204402, the first in the chain, carries that list's fingerprint.
```

`qr_verify()` takes a proof id, a proof link, a draw from this package or the proof record itself. The report has `ok` (`TRUE` only when every counted check passed), `state`, `failed`, `pending`, `waiting` and `checks`; `as.data.frame(report)` gives the checks as a table. `timestamp = FALSE` skips the Bitcoin check, the only one that contacts a server other than qrandom.org, and `chain = FALSE` skips the link from the next batch.

A block is published once the service has finished using it, usually within 20 minutes; until then the report is pending. A check in the `waiting` state (the Bitcoin timestamp in its first hours, or the link from the next batch before there is one) is listed but not counted.

The main [README](../README.md#what-checking-a-proof-means) explains what each check means.

## Functions

Each of these returns a draw with `result`, `source`, `time`, `proof_id` and `proof_url`. A flat answer comes back as a vector. Every function takes a `client` as its last argument; left out, the key is read from `QRANDOM_KEY`.

| Function | Result |
|---|---|
| `qr_integers(min, max, count = 1, unique = FALSE)` | whole numbers, both ends included |
| `qr_dice(roll = "1d6")` | a list with `rolls` and `total` |
| `qr_coin(count = 1)` | `"heads"` and `"tails"` |
| `qr_pick(items, count = 1, unique = TRUE)` | entries from your list; `"Ann*3"` gives Ann three chances |
| `qr_shuffle(items)` | the whole list in random order |
| `qr_strings(length = 16, count = 1, chars = NULL, ...)` | random text |
| `qr_uuids(count = 1, version = 4)` | version 4 UUIDs, or time-ordered version 7 |
| `qr_decimals(count = 1, places = 6)` | numbers from 0 up to 1 |
| `qr_bytes(count = 32, format = "hex")` | public bytes as hex or base64; not for secrets |
| `qr_teams(items, teams = NULL, size = NULL)` | your list split into teams |
| `qr_cards(count = 1, decks = 1, jokers = FALSE)` | playing cards such as `"QH"` and `"10S"` |
| `qr_sets(min, max, pick, sets = 1, sort = FALSE)` | several sets of numbers, no repeats inside a set |
| `qr_gaussian(count = 1, mean = 0, sd = 1, places = 6)` | numbers from a normal distribution |
| `qr_seed(bits = 31)` | one seed, as decimal text, hex and its size |
| `qr_set_seed()` | draws a seed and calls `set.seed()` with it |
| `qr_assign(items, n, arms, ratio, block)` | participants allocated to study arms |

```r
q <- qr_client("YOUR_KEY")
d <- qr_integers(1, 100, count = 5, client = q)
d$result
qr_verify(d)       # checks it here, on your machine
q$remaining        # requests left today
```

When the API refuses a request the function stops with a condition of class `qr_error`, whose `status` is the HTTP status.

## Announced draws and entry forms

For a giveaway or raffle, an announced draw gives you a public page instead of a single result. The entry list is locked and fingerprinted the moment the draw is made, the draw runs by itself at its time, and anyone with the link can check every step.

```r
d <- qr_create_draw("Spring giveaway", c("Ann Lee", "Ben Ortiz", "Cara Singh"),
                    backups = 1, draw_at = "2027-01-15T18:00:00Z")
d$url              # the page to share with entrants
```

If you do not have the list yet, open an entry form. People add themselves from a link or a QR code, and the form shuts by itself at the closing time.

```r
f <- qr_create_form("Spring fair raffle", closes_at = Sys.time() + 7 * 86400, winners = 2)
f$url              # where people enter
```

| Function | What it does |
|---|---|
| `qr_create_draw()`, `qr_get_draw()`, `qr_draws()` | Set up a draw, read it, list yours |
| `qr_replace_winner(id, place, reason)` | Replace a winner with the next backup. The reason is required and the page shows it |
| `qr_list_draw()`, `qr_delete_draw()` | List a draw publicly (cannot be undone); delete one |
| `qr_create_form()`, `qr_get_form()`, `qr_forms()` | Open a form, read it, list yours |
| `qr_remove_entry(id, key)`, `qr_cancel_form()` | Remove an entry that breaks your rules; cancel a form |

No call adds or edits an entry: entrants add themselves, and the host can only remove one.

## Secrets built on your machine

Results with a proof are public, so they are not for secrets. `qr_password()`, `qr_token()`, `qr_secret_key()` and `qr_codes()` fetch private quantum bytes (no proof, nothing kept), mix them with randomness from your own operating system and build the secret locally. Nothing they make is sent anywhere.

## The engine

`qr_engine_run(spec, src)` is the mapping code the service runs: it turns a run of bytes into a result by the fixed rules in [SPEC.md](../SPEC.md). `qr_shape()` rebuilds an API answer from a proof, and `qr_read_timestamp()` reads an OpenTimestamps proof file.

## Tests

```
R CMD build r
R CMD check qrandomorg_0.6.0.tar.gz
```

The tests run against copies of the shared cases in [vectors](../vectors/), the same ones the other libraries are tested against, and never call the real service.

## License

MIT. See [LICENSE](../LICENSE).
