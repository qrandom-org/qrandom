// Draw five cards with plain fetch (Node 18 or later). Set QRANDOM_KEY to your API key first.
// The qrandom-org package does this in one line and can check the proof; this shows the bare call.
const response = await fetch('https://www.qrandom.org/api/v1/cards?count=5', {
  headers: { 'x-api-key': process.env.QRANDOM_KEY },
});
const answer = await response.json();
if (!response.ok) throw new Error(answer.error);

console.log('Cards:', answer.result.join(' '));
console.log('Proof:', answer.proof.url);
