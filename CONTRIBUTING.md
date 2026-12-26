# Contributing

Bug reports, fixes and new examples are welcome.

## Reporting a problem

Open an [issue](https://github.com/qrandom-org/qrandom/issues) and include the library and version, what you ran and what came back. Leave your API key out. If a proof is involved, its id helps.

For anything about security, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Sending a change

1. Run the tests before you send it.
   - Python: `cd python && pip install -e . && python -m unittest discover -s tests`
   - JavaScript: `cd js && npm test`
2. Keep both libraries in step. A new call or option goes into Python and JavaScript together, and into `openapi.yaml`.
3. Neither library has dependencies. Please keep it that way. The same goes for the connectors in `mcp/` and `sheets/`, which are one file each.
4. The rules that turn bytes into results are fixed by [SPEC.md](SPEC.md) and checked against [vectors/engine.json](vectors/engine.json) and [vectors/shape.json](vectors/shape.json). A change there has to match what the service runs, so open an issue first.

## New examples

An example in another language goes in `examples/http/`, as one short file that makes a call and prints the result and the proof link. Read the key from the `QRANDOM_KEY` environment variable.
