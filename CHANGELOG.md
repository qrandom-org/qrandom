# Changelog

The libraries share one version number.

## 0.6.0

- New: a [Go library](go/), `github.com/qrandom-org/qrandom/go`. It makes every API call, checks a proof with the same six checks, and has a command-line checker: `go run github.com/qrandom-org/qrandom/go/cmd/qrandom-org@latest verify <id>`. No dependencies outside the standard library.
- New: an [R package](r/), `qrandomorg`. It makes every API call and checks a proof with the same six checks. `qr_set_seed()` seeds R's random number generator from a draw you can cite, and `qr_assign()` returns the allocation as a data frame.
- Both are tested against the shared cases in [vectors](vectors/) and give the same answers as the Python and JavaScript libraries, including the same digits for Gaussian values.
- Python and JavaScript: no changes to the code.

## 0.5.0

- `verify()` and the command line run a sixth check, `chain`: the batch committed next carries the fingerprint of this batch's record, as the site's proof pages check. It reads only files on qrandom.org. A batch committed before the records were chained is looked up in the published list of earlier records, which the first chained batch carries by its fingerprint. The check reports `waiting`, and is not counted, for the newest batch until another follows it. `chain=False` (Python) or `chain: false` (JavaScript) skips it.
- `replace_winner()` / `replaceWinner()` now need a `reason` of 3 to 140 characters, which the draw's page shows. The API refuses the call without one, and the libraries raise before sending it.
- `create_form()` / `createForm()` take `confirm_email` / `confirmEmail`: entrants confirm an email address with a code, and an address enters once. A form's answer carries `confirm_email`.
- Your own draw from such a form returns `winner_emails` and `backup_emails` once drawn. No other key gets them.
- [SPEC.md](SPEC.md) describes `prev` in a commitment and how to check it; [openapi.yaml](openapi.yaml) has the new fields.

## 0.4.1

Documentation only; the code is the same as 0.4.0.

- The READMEs say up front that the libraries run giveaways, and the main README has a section on announced draws and entry forms.
- New examples: [announced-draw.py](examples/apps/announced-draw.py), [entry-form.mjs](examples/apps/entry-form.mjs) and [announced-draw.sh](examples/http/announced-draw.sh).
- [openapi.yaml](openapi.yaml) groups announced draws and entry forms under their own heading.

## 0.4.0

- Three new calls, each with a proof: `gaussian()` (numbers from a normal distribution), `seed()` (one seed for a random number generator, to cite in a methods section) and `assign()` (participants allocated to study arms in permuted blocks, with an allocation ratio).
- `uuids()` takes `version=7` (Python) or `{ version: 7 }` (JavaScript) for time-ordered UUIDs.
- Announced draws: `create_draw()` / `createDraw()` sets up a giveaway with a public page, a locked entry list and a set draw time; `get_draw()`, `draws()` and `delete_draw()` read and manage them.
- Entry forms: `create_form()` / `createForm()` opens a page where people enter themselves; the answer carries the entry link and pictures with a QR code (`qr`, `wide`, `tall`). `get_form()`, `forms()`, `remove_entry()`, `cancel_form()`.
- Draws also give a `certificate` link and `pictures`; `replace_winner()` moves a backup up and `list_draw()` lists a draw publicly.
- Secrets built on your own machine: `password()`, `token()`, `secret_key()` / `secretKey()` and `codes()`. Each fetches private bytes, mixes them with local randomness and builds the secret locally. The secret is never sent anywhere.
- `shape()` and `verify(expect=...)` rebuild the new answers from a proof. [SPEC.md](SPEC.md) section 6 has the rules, including the fixed arithmetic that makes a Gaussian answer come out the same in every language, and [vectors/shape.json](vectors/shape.json) has shared test cases.
- [openapi.yaml](openapi.yaml) describes the new endpoints. The [mcp](mcp/) connector gains `random_seed` and `assign_groups`.

## 0.3.0

- `verify()` and the command line run a fifth check, `timestamp`: the batch's published fingerprints against their Bitcoin timestamp (OpenTimestamps), as the site's proof pages do. It reads one block header from a public block explorer (mempool.space by default; `explorer` sets another).
- A new check state, `waiting`, for a timestamp that has not reached Bitcoin yet or a block explorer that cannot be reached. It is listed but not counted: `ok`, `state` and the exit code are unchanged by it. `Report.waiting` and `Report.counted` say what happened.
- `timestamp=False` (Python), `timestamp: false` (JavaScript) and `--no-timestamp` skip the check, for use with no third-party requests.
- `read_timestamp()` / `readTimestamp()` read an OpenTimestamps proof file. No new dependencies.
- [vectors/timestamp.json](vectors/timestamp.json): one published timestamp proof as a shared test case.

Also since 0.2.0, outside the packages:

- [mcp](mcp/): a connector for AI assistants (an MCP server). One file, no dependencies.
- [sheets](sheets/): a Google Sheets script that adds a QRandom menu to fill cells, shuffle rows and pick winners.
- [SPEC.md](SPEC.md) and the README: where the outside timestamps for commitments are published (OpenTimestamps proofs, confirmed in the Bitcoin blockchain), and what the site's proof pages check with them.

## 0.2.0

- A command to check a proof with nothing to set up: `npx qrandom-org verify <id>` and `python -m qrandom_org verify <id>` (also installed as `qrandom-org`). It exits with 0 when every check passed, 1 when one failed and 2 when the random data is not public yet. `proof <id>` prints the proof record.
- [SPEC.md](SPEC.md): the proof record, the mapping engine and the checking steps, written out so a verifier can be built in any language.
- [openapi.yaml](openapi.yaml): an OpenAPI 3 description of every endpoint.
- [examples](examples/): plain HTTP calls in eleven languages and tools, and three small programs.
- Python: `fetch_proof()` raises `LookupError` with a clear message when a proof does not exist.
- JavaScript: `verify()` now works on Node 18, where it failed in 0.1.0.
- JavaScript: answers that are not used are read to the end, which releases the connection.

## 0.1.0

- First release: a client for every developer API endpoint, the `qr-engine/1` mapping engine and `verify()`, in Python and JavaScript.
