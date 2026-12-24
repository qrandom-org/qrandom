# Roll 2d6 with PowerShell. Set $env:QRANDOM_KEY to your API key first.
$answer = Invoke-RestMethod -Uri "https://www.qrandom.org/api/v1/dice?roll=2d6" -Headers @{ "x-api-key" = $env:QRANDOM_KEY }
"Total: $($answer.result.total)"
"Proof: $($answer.proof.url)"
