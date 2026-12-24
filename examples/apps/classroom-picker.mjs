// Call on students at random without repeats until everyone has had a turn.
//
//   npm install qrandom-org
//   node classroom-picker.mjs Ava Ben Chloe Diego Emma
//
// Set QRANDOM_KEY to your API key first. One request shuffles the whole class; pressing Enter
// then walks through that order, so a lesson uses one request, not one per student.
import { createInterface } from 'node:readline';
import { QRandom } from 'qrandom-org';

const students = process.argv.slice(2);
if (students.length < 2) {
  console.error('usage: node classroom-picker.mjs <name> <name> ...');
  process.exit(64);
}

const draw = await new QRandom().shuffle(students);
console.log(`Order fixed. Proof: ${draw.proofUrl}`);

const rl = createInterface({ input: process.stdin });
const prompt = i => process.stdout.write(`Press Enter for student ${i + 1} of ${students.length} `);
let turn = 0;
prompt(turn);
for await (const _ of rl) {
  console.log(`  ${draw.result[turn++]}`);
  if (turn === students.length) break;
  prompt(turn);
}
rl.close();
console.log(turn === students.length ? 'Everyone has had a turn.' : `\nStopped after ${turn} of ${students.length}.`);
