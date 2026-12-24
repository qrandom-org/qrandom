"""Pick two names with nothing but the standard library. Set QRANDOM_KEY to your API key first.

The qrandom-org package does this in one line and can check the proof; this shows the bare call.
"""
import json
import os
import urllib.parse
import urllib.request

query = urllib.parse.urlencode({"items": "Ann,Ben,Chloe,Diego", "count": 2})
request = urllib.request.Request(
    "https://www.qrandom.org/api/v1/pick?" + query,
    headers={"x-api-key": os.environ["QRANDOM_KEY"]},
)
with urllib.request.urlopen(request) as response:
    answer = json.load(response)

print("Picked:", ", ".join(answer["result"]))
print("Proof:", answer["proof"]["url"])
