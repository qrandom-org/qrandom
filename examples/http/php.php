<?php
// Roll 2d6 in PHP. Set QRANDOM_KEY to your API key first.
$ch = curl_init("https://www.qrandom.org/api/v1/dice?roll=2d6");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ["x-api-key: " . getenv("QRANDOM_KEY")],
]);
$answer = json_decode(curl_exec($ch), true);
if (curl_getinfo($ch, CURLINFO_HTTP_CODE) !== 200) {
    fwrite(STDERR, "request failed: " . ($answer["error"] ?? "no answer") . "\n");
    exit(1);
}
echo "Total: " . $answer["result"]["total"] . "\n";
echo "Proof: " . $answer["proof"]["url"] . "\n";
