#!/bin/sh
# Set up an announced draw, then open an entry form, with plain curl.
# These two calls send a JSON body. The body's SHA-256, in hex, goes in the x-amz-content-sha256 header:
# the network in front of the API refuses a body without it.
# Set QRANDOM_KEY to your API key first.

post() {
  curl -s -X POST "https://www.qrandom.org/api/v1/$1" \
    -H "x-api-key: $QRANDOM_KEY" -H "content-type: application/json" \
    -H "x-amz-content-sha256: $(printf '%s' "$2" | sha256sum | cut -d' ' -f1)" \
    -d "$2"
  echo
}

# A draw with its full entry list, run at a set time. The answer's "url" is the public page.
post draws '{"title": "Spring giveaway", "entries": ["Ann Lee", "Ben Ortiz", "Cara Singh"], "winners": 1, "backups": 1, "draw_at": "2027-01-15T18:00:00Z"}'

# An entry form: people add themselves until the closing time. The answer's "url" is the entry page,
# and "pictures" links three images with a QR code to it.
post forms '{"title": "Spring fair raffle", "closes_at": "2027-01-15T18:00:00Z", "winners": 2}'

# Reading one back needs no body:
#   curl -H "x-api-key: $QRANDOM_KEY" https://www.qrandom.org/api/v1/draws/DRAW_ID
#   curl -H "x-api-key: $QRANDOM_KEY" https://www.qrandom.org/api/v1/forms/FORM_ID
