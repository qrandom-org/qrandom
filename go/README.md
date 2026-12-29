# QRandom for Go

Official Go client for [QRandom](https://www.qrandom.org): random numbers, dice, cards, picks, shuffles, strings and UUIDs drawn from a quantum random number generator. Every result comes with a **proof**, a public record of the request and the random bytes it used, and this library can check a proof on your own machine.

It also runs giveaways: [announced draws](#announced-draws) with a public page and a locked entry list, and [entry forms](#entry-forms) where people add themselves from a link or a QR code.

No dependencies outside the standard library. Go 1.21 or later.

```
go get github.com/qrandom-org/qrandom/go
```

The package is named `qrandom`:

```go
import qrandom "github.com/qrandom-org/qrandom/go"
```

## Check a proof

No key needed. Use the id or link of any QRandom result:

```
go run github.com/qrandom-org/qrandom/go/cmd/qrandom-org@latest verify HGMYGWR76R7L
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

The command exits with 0 when every check passed, 1 when one failed and 2 when the random data is not public yet. `--json` prints the report as JSON, `--no-timestamp` skips the Bitcoin check, and `proof <id>` prints the proof record.

In code:

```go
report, err := qrandom.Verify("HGMYGWR76R7L", nil)
if err != nil {
	log.Fatal(err)
}
fmt.Println(report)        // the lines above
fmt.Println(report.OK())   // true only when every counted check passed
```

`Verify` takes a proof id, a proof link or the proof record itself. `VerifyOptions` holds `Expect` (the answer you were given, to confirm the proof produces it), `NoTimestamp` (skip the one check that contacts a server other than qrandom.org), `NoChain`, `Explorer`, `BaseURL` and `Timeout`.

A report has `OK()`, `Failed()`, `Pending()`, `Waiting()`, `State()` and `Checks`, each check with a `Name`, a `State` and a sentence in `Detail`. A block is published once the service has finished using it, usually within 20 minutes; until then the report is pending. A check in the `waiting` state (the Bitcoin timestamp in its first hours, or the link from the next batch before there is one) is listed but not counted.

The main [README](../README.md#what-checking-a-proof-means) explains what each check means.

## Quick start

Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab). A key allows 1,000 requests a day.

```go
q := qrandom.New("YOUR_KEY") // an empty key is read from the QRANDOM_KEY environment variable

draw, err := q.Integers(1, 100, 5, false)
if err != nil {
	log.Fatal(err)
}
fmt.Println(draw.Ints())    // [42 7 93 18 61]
fmt.Println(draw.ProofURL)  // a page anyone can open to check it

report, _ := draw.Verify()  // checks it here, on your machine
fmt.Println(report.OK())
```

Keep the key on a server. A key built into an app that runs on other people's devices is visible to them.

## Methods

Each of these returns a `*Draw` with `Result`, `Source`, `Time`, `ProofID` and `ProofURL`. `Result` is the decoded answer: whole numbers are `int64`, lists are `[]any` and objects are `map[string]any`. `draw.Ints()` and `draw.Strings()` give a flat answer as a typed slice.

| Method | Result |
|---|---|
| `Integers(min, max, count, unique)` | whole numbers, both ends included |
| `Dice(roll)` | rolls and their total for `"2d6"`; groups join with `+` |
| `Coin(count)` | `heads` and `tails` |
| `Pick(items, count, unique)` | entries from your list; `"Ann*3"` gives Ann three chances |
| `Shuffle(items)` | the whole list in random order |
| `Strings(length, count)` | random text from digits and letters |
| `StringsFrom(chars, length, count)` | random text from your own characters |
| `UUIDs(count, version)` | version 4 UUIDs, or time-ordered version 7 |
| `Decimals(count, places)` | numbers from 0 up to 1 |
| `Bytes(count, format)` | public bytes as `"hex"` or `"base64"`; not for secrets |
| `Teams(items, teams, size)` | your list split into teams; give one of the two and 0 for the other |
| `Cards(count, decks, jokers)` | playing cards such as `QH` and `10S` |
| `Sets(min, max, pick, sets, sort)` | several sets of numbers, no repeats inside a set |
| `Gaussian(count, mean, sd, places)` | numbers from a normal distribution |
| `Seed(bits)` | one seed for a random number generator, with a proof to cite |
| `Assign(AssignOptions{...})` | participants allocated to study arms, in blocks and by ratio |

After each call, `q.Limit` and `q.Remaining` hold the day's allowance, and `q.Usage()` reads it without counting as a request. When the API refuses a request the error is a `*qrandom.Error` with the HTTP `Status` and a `Message`.

## Announced draws

For a giveaway or raffle, an announced draw gives you a public page instead of a single result. The entry list is locked and fingerprinted the moment the draw is made, the page counts down, the draw runs by itself at its time, and anyone with the link can check every step.

```go
draw, err := q.CreateDraw(qrandom.DrawOptions{
	Title:   "Spring giveaway",
	Entries: []string{"Ann Lee", "Ben Ortiz", "Cara Singh"},
	Backups: 1,
	DrawAt:  time.Date(2027, 1, 15, 18, 0, 0, 0, time.UTC),
})
fmt.Println(draw["url"]) // the page to share with entrants
```

| Method | What it does |
|---|---|
| `CreateDraw(DrawOptions{...})` | Set up a draw from a list you hold, now or at a set time |
| `GetDraw(id)` | Read the status, and the winners once it has run |
| `Draws()` | Your draws, newest first |
| `ReplaceWinner(id, place, reason)` | Replace a winner with the next backup. The reason is required and the page shows it |
| `ListDraw(id)` | Put a draw on the public draws page. This cannot be undone |
| `DeleteDraw(id)` | Delete a draw. Its page keeps a note that it existed |

`DrawOptions` also holds `Winners`, `Prizes`, `Mix`, `HideEntries`, `Tickets`, `Once` and `Listed`. A draw set for later mixes in a public random value that does not exist yet, so not even QRandom can know the result early.

## Entry forms

If you do not have the list yet, open an entry form. People add themselves from a link or a QR code, the form shuts by itself at the closing time, and its entries become the locked list of the draw.

```go
form, err := q.CreateForm(qrandom.FormOptions{
	Title:    "Spring fair raffle",
	ClosesAt: time.Now().Add(7 * 24 * time.Hour),
	Winners:  2,
})
fmt.Println(form["url"])      // where people enter
fmt.Println(form["pictures"]) // pictures with the QR code, to post or print
```

| Method | What it does |
|---|---|
| `CreateForm(FormOptions{...})` | Open a form that closes at a set time |
| `GetForm(id)` | Read the status, the count and the entries |
| `Forms()` | Your forms, newest first |
| `RemoveEntry(formID, key)` | Remove an entry that breaks your rules |
| `CancelForm(id)` | Cancel an open form; no draw runs |

`FormOptions` also holds `Backups`, `DrawAt`, `Label`, `Prizes`, `Mix`, `HideEntries`, `Listed` and `ConfirmEmail`, which has entrants confirm each entry by email, one entry per address. No call adds or edits an entry: entrants add themselves, and the host can only remove one.

## Secrets built on your machine

Results with a proof are public, so they are not for secrets. These helpers fetch private quantum bytes (no proof, nothing kept), mix them with randomness from your own operating system and build the secret locally. Nothing they make is sent anywhere.

| Method | Result |
|---|---|
| `Password(PasswordOptions{...})` | a password with at least one character of every kind switched on |
| `Token(nbytes, format, prefix)` | an API token as `"hex"`, `"base64url"` or `"base62"` |
| `SecretKey(kind)` | a framework secret: django, flask, rails, laravel, symfony, express, nextauth, jwt256, jwt384 or jwt512 |
| `Codes(CodeOptions{...})` | voucher codes, no two the same |
| `PrivateBytes(count, format)` | the private bytes themselves |

## The engine

`qrandom.Run(spec, src)` is the mapping code the service runs: it turns a run of bytes into a result by the fixed rules in [SPEC.md](../SPEC.md). `Shape` rebuilds an API answer from a proof, and `ReadTimestamp` reads an OpenTimestamps proof file. All three are what `Verify` is built from.

## Tests

```
go test ./...
```

The tests run against the shared cases in [vectors](../vectors/), the same ones the other libraries are tested against, and never call the real service.

## License

[MIT](LICENSE)
