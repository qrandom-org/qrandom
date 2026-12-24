#!/usr/bin/env bash
# Five numbers from 1 to 100, with curl. Set QRANDOM_KEY to your API key first.
curl -sS -H "x-api-key: $QRANDOM_KEY" "https://www.qrandom.org/api/v1/integers?min=1&max=100&count=5"
echo

# The same call as plain text: one value per line, nothing else.
curl -sS -H "x-api-key: $QRANDOM_KEY" "https://www.qrandom.org/api/v1/integers?min=1&max=100&count=5&output=text"
