#!/usr/bin/env node
// Command line: check a QRandom proof.
//
//   npx qrandom-org verify HGMYGWR76R7L
//   npx qrandom-org proof HGMYGWR76R7L
//
// verify exits with 0 when every check passed, 1 when one failed and 2 when the random data
// is not public yet (try again in 20 minutes). Neither command needs an API key.
// The Bitcoin timestamp check asks a public block explorer; --no-timestamp skips it.

import { readFileSync } from 'node:fs';
import { fetchProof, verify } from '../src/index.js';

const USAGE = `Usage:
  qrandom-org verify <proof id or link> [--json] [--no-timestamp]   check a proof on this machine
  qrandom-org proof <proof id or link>             print the proof record as JSON
  qrandom-org --version

verify exits with 0 when every check passed, 1 when one failed,
and 2 when the random data is not public yet (try again in 20 minutes).
The Bitcoin timestamp check asks a public block explorer (mempool.space).
While it is waiting it is listed but not counted. --no-timestamp skips it.`;

async function main(argv) {
  const asJson = argv.includes('--json');
  const stamp = !argv.includes('--no-timestamp');
  const args = argv.filter(a => a !== '--json' && a !== '--no-timestamp');
  if (args.length === 1 && ['--version', '-V'].includes(args[0])) {
    console.log(`qrandom-org ${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}`);
    return 0;
  }
  if (args.length !== 2 || !['verify', 'proof'].includes(args[0])) {
    console.log(USAGE);
    return args.length === 1 && ['--help', '-h', 'help'].includes(args[0]) ? 0 : 64;
  }
  try {
    if (args[0] === 'proof') {
      console.log(JSON.stringify(await fetchProof(args[1]), null, 2));
      return 0;
    }
    const report = await verify(args[1], { timestamp: stamp });
    console.log(asJson ? JSON.stringify({ id: report.proofId, state: report.state, checks: report.checks }, null, 2) : String(report));
    return report.ok ? 0 : report.failed ? 1 : 2;
  } catch (e) {
    console.error(`qrandom-org: ${e.message}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
