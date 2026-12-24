# Changelog

Both packages share one version number.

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
