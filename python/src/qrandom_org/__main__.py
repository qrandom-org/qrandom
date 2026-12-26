"""Command line: check a QRandom proof.

    python -m qrandom_org verify HGMYGWR76R7L
    python -m qrandom_org proof HGMYGWR76R7L

verify exits with 0 when every check passed, 1 when one failed and 2 when the random data
is not public yet (try again in 20 minutes). Neither command needs an API key.
The Bitcoin timestamp check asks a public block explorer; --no-timestamp skips it.
"""
import json
import sys

from . import __version__, fetch_proof, verify

USAGE = """Usage:
  qrandom-org verify <proof id or link> [--json] [--no-timestamp]   check a proof on this machine
  qrandom-org proof <proof id or link>             print the proof record as JSON
  qrandom-org --version

verify exits with 0 when every check passed, 1 when one failed,
and 2 when the random data is not public yet (try again in 20 minutes).
The Bitcoin timestamp check asks a public block explorer (mempool.space).
While it is waiting it is listed but not counted. --no-timestamp skips it."""


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    as_json = "--json" in args
    stamp = "--no-timestamp" not in args
    args = [a for a in args if a not in ("--json", "--no-timestamp")]
    if args in (["--version"], ["-V"]):
        print("qrandom-org %s" % __version__)
        return 0
    if len(args) != 2 or args[0] not in ("verify", "proof"):
        print(USAGE)
        return 0 if args in (["--help"], ["-h"], ["help"]) else 64
    try:
        if args[0] == "proof":
            print(json.dumps(fetch_proof(args[1]), indent=2))
            return 0
        report = verify(args[1], timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        print("qrandom-org: %s" % e, file=sys.stderr)
        return 1
    if as_json:
        print(json.dumps({"id": report.proof_id, "state": report.state,
                          "checks": [{"name": c.name, "state": c.state, "detail": c.detail} for c in report.checks]}, indent=2))
    else:
        print(report)
    return 0 if report.ok else 1 if report.failed else 2


if __name__ == "__main__":
    sys.exit(main())
