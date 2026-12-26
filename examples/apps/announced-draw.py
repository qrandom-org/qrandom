"""Set up an announced draw: a public page with a locked entry list that draws by itself at a set time.

    pip install qrandom-org
    python announced-draw.py entries.txt "Spring giveaway" 2027-01-15T18:00:00Z

entries.txt has one entry per line. Set QRANDOM_KEY to your API key first.
Run it again with the draw's id in place of the three arguments to see the result:

    python announced-draw.py DPL6QL4YVM
"""
import sys

from qrandom_org import QRandom


def show(draw):
    print("%s: %s" % (draw["title"], draw["url"]))
    if draw["status"] == "drawn":
        for place, name in enumerate(draw["winners"], 1):
            print("  %d. %s" % (place, name))
        if draw["backups"]:
            print("  Backups, in order: %s" % ", ".join(draw["backups"]))
        print("  Certificate to print: %s" % draw["certificate"])
    else:
        print("  %d entries locked. The draw runs at %s." % (draw["entry_count"], draw["draw_at"]))
        print("  Picture to post, with a code to scan: %s" % draw["pictures"]["wide"])


def main():
    q = QRandom()
    if len(sys.argv) == 2:
        return show(q.get_draw(sys.argv[1]))
    if len(sys.argv) != 4:
        sys.exit('usage: python announced-draw.py <entries file> "<title>" <draw time>   or   python announced-draw.py <draw id>')
    with open(sys.argv[1], encoding="utf-8") as f:
        entries = [line.strip() for line in f if line.strip()]
    # The list is locked and fingerprinted now. Entrants can open the page, watch the countdown and check the result.
    show(q.create_draw(sys.argv[2], entries, winners=1, backups=2, draw_at=sys.argv[3]))


if __name__ == "__main__":
    main()
