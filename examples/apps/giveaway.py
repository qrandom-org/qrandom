"""Draw giveaway winners from a file of entries, and print a proof link to post with the result.

    pip install qrandom-org
    python giveaway.py entries.txt 3

entries.txt has one entry per line. Set QRANDOM_KEY to your API key first.
"""
import sys

from qrandom_org import QRandom


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: python giveaway.py <entries file> <number of winners>")
    with open(sys.argv[1], encoding="utf-8") as f:
        entries = [line.strip() for line in f if line.strip()]
    winners = int(sys.argv[2])

    draw = QRandom().pick(entries, count=winners)

    print("Drawn from %d entries at %s" % (len(entries), draw.time))
    for place, name in enumerate(draw.result, 1):
        print("%d. %s" % (place, name))
    print()
    print("Anyone can check this draw: %s" % draw.proof_url)

    report = draw.verify()
    if report.failed:
        sys.exit("The proof did not check out:\n%s" % report)
    print("Checked here: %s" % ("all checks passed" if report.ok else "passed so far; the random data becomes public within 20 minutes"))


if __name__ == "__main__":
    main()
