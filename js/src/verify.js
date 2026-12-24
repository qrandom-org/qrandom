// Check a QRandom proof without trusting the service that issued it.
//
// A proof records the request, the random bytes it used and where those bytes sit in the
// published stream. Checking it means:
//   1. the bytes still match their fingerprint,
//   2. re-running the open mapping code on those bytes gives the same result,
//   3. the block the bytes came from had its fingerprint published before the draw,
//   4. the published block really holds those bytes at the stated place.
// Steps 3 and 4 read public files from the site. Step 4 can be "pending": a block is published
// once the service has finished using it, usually within 20 minutes.

import { ByteSource, ENGINE_VERSION, hexToBytes, run, sha256Hex } from './engine.js';

export const SITE = 'https://www.qrandom.org';
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['S', 'H', 'D', 'C'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const drain = r => r.arrayBuffer().catch(() => {});   // read an answer we will not use, so the connection is released

/** The outcome of checking a proof: state is "ok", "pending" (nothing failed, data not public yet) or "failed". */
export class Report {
  constructor(proofId, checks) { this.proofId = proofId; this.checks = checks; }
  get failed() { return this.checks.some(c => c.state === 'failed'); }
  get pending() { return !this.failed && this.checks.some(c => c.state === 'pending'); }
  get ok() { return this.checks.length > 0 && this.checks.every(c => c.state === 'ok'); }
  get state() { return this.failed ? 'failed' : this.pending ? 'pending' : 'ok'; }
  toString() { return [`Proof ${this.proofId}: ${this.state}`, ...this.checks.map(c => `  [${c.state}] ${c.name}: ${c.detail}`)].join('\n'); }
}

/** Download a proof by its id or link. Needs no API key. */
export async function fetchProof(proofId, { baseUrl = SITE, fetch: f = globalThis.fetch } = {}) {
  const id = String(proofId).trim().replace(/\/+$/, '').split('/').pop().toUpperCase();
  const r = await f(`${baseUrl.replace(/\/+$/, '')}/api/proof?id=${encodeURIComponent(id)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `proof ${id}: the site answered ${r.status}`);
  return body;
}

/**
 * The developer API's answer rebuilt from a proof, or null when the proof is not an API call or
 * does not carry what is needed (a very long item list is stored as a fingerprint only).
 * A proof stores the raw draw: indexes and numbers. The API turns those into heads and tails,
 * names, cards and so on by fixed public rules; this repeats them.
 */
export function shape(proof) {
  const tool = proof.tool || '', r = proof.result, c = proof.ctx || {};
  if (!tool.startsWith('api-')) return null;
  try {
    switch (tool.slice(4)) {
      case 'integers': return r;
      case 'dice': return { rolls: r, total: r.flat().reduce((a, b) => a + b, 0) };
      case 'coin': return r.map(x => (x ? 'heads' : 'tails'));
      case 'pick': case 'shuffle': {
        const items = c.items;
        if (!Array.isArray(items)) return null;
        if (c.weights) {
          const owner = c.weights.flatMap((w, i) => Array(w).fill(i));
          if (!proof.spec.unique) return r.map(t => items[owner[t]]);
          return [...new Set(r.map(t => owner[t]))].slice(0, c.count).map(i => items[i]);
        }
        return r.map(i => items[i]);
      }
      case 'strings': {
        const out = [];
        for (let k = 0; k < r.length; k += c.length) out.push(r.slice(k, k + c.length).map(i => c.chars[i]).join(''));
        return typeof c.chars === 'string' && c.length > 0 ? out : null;
      }
      case 'uuids': {
        const out = [];
        for (let k = 0; k < r.length; k += 16) {
          const b = r.slice(k, k + 16);
          b[6] = (b[6] & 0x0f) | 0x40;
          b[8] = (b[8] & 0x3f) | 0x80;
          const h = b.map(x => x.toString(16).padStart(2, '0')).join('');
          out.push(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
        }
        return out;
      }
      case 'decimals': return Number.isInteger(c.places) ? r.map(x => Number(`${x}e-${c.places}`)) : null;
      case 'bytes': return (c.format || 'hex') === 'hex' ? r.map(x => x.toString(16).padStart(2, '0')).join('') : btoa(String.fromCharCode(...r));
      case 'teams': {
        if (!Array.isArray(c.items) || !(c.teams > 0)) return null;
        return { teams: Array.from({ length: c.teams }, (_, t) => r.filter((_, k) => k % c.teams === t).map(i => c.items[i])) };
      }
      case 'cards': {
        const per = c.jokers ? 54 : 52;
        return r.map(x => (x % per >= 52 ? 'JOKER' : RANKS[(x % per) % 13] + SUITS[Math.floor((x % per) / 13)]));
      }
      case 'sets': return c.sort ? r.map(s => [...s].sort((a, b) => a - b)) : r;
      default: return null;
    }
  } catch (_) {
    return null;
  }
}

/**
 * Check a proof. `proof` is a proof id, a proof link or the proof object itself.
 * options.expect: the result the API gave you; one more check confirms it is what the proof produces.
 * Resolves to a Report; report.ok is true only when every check passed.
 */
export async function verify(proof, { baseUrl = SITE, fetch: f = globalThis.fetch, expect } = {}) {
  const base = baseUrl.replace(/\/+$/, '');
  if (typeof proof !== 'object' || proof === null) proof = await fetchProof(proof, { baseUrl: base, fetch: f });
  const checks = [];
  const add = (name, state, detail) => checks.push({ name, state, detail });

  const data = hexToBytes(proof.bytes_hex);
  const match = (await sha256Hex(data)) === proof.bytes_sha256;
  add('bytes', match ? 'ok' : 'failed', match ? 'The random data matches its fingerprint.' : 'The random data does not match its fingerprint.');

  if (proof.engine !== ENGINE_VERSION) {
    add('engine', 'failed', `The proof was made with ${proof.engine}; this library runs ${ENGINE_VERSION}.`);
  } else {
    try {
      const src = new ByteSource(data);
      const again = run(proof.spec, src);
      const ok = same(again, proof.result) && src.used === data.length;
      add('rerun', ok ? 'ok' : 'failed', ok ? 'Re-running the draw on the same data gives the same result.' : 'Re-running the draw on the same data gives a different result.');
    } catch (e) {
      add('rerun', 'failed', `The draw could not be re-run: ${e.message}`);
    }
  }

  if (expect !== undefined) {
    const api = String(proof.tool || '').startsWith('api-');
    const shaped = shape(proof);
    if (shaped === null && api) {
      add('result', 'failed', 'The proof does not carry what is needed to rebuild the API answer (a long list is stored as a fingerprint only).');
    } else {
      const ok = same(shaped === null ? proof.result : shaped, expect);
      add('result', ok ? 'ok' : 'failed', ok ? 'The answer you were given is what the proof produces.' : 'The answer you were given is not what the proof produces.');
    }
  }

  const when = new Date(proof.time);
  let offset = 0;
  for (const seg of proof.segments || []) {
    const part = data.slice(offset, offset + seg.length);
    offset += seg.length;
    const label = `block ${seg.seq}`;
    let commit;
    try {
      const r = await f(`${base}/data/commit/${seg.batch}.json`);
      if (!r.ok) { await drain(r); throw new Error(`the site answered ${r.status}`); }
      commit = await r.json();
    } catch (e) {
      add('locked in', 'failed', `The published record for ${label} could not be loaded: ${e.message}`);
      continue;
    }
    const entry = (commit.blocks || []).find(b => b.seq === seg.seq);
    const locked = !!entry && entry.sha256 === seg.block_sha256 && new Date(commit.time) <= when;
    add('locked in', locked ? 'ok' : 'failed', locked
      ? `The fingerprint of ${label} was published at ${commit.time}, before the draw at ${proof.time}.`
      : `The fingerprint of ${label} does not match the published one, or was published after the draw.`);
    let br;
    try {
      br = await f(`${base}/data/blocks/${String(seg.seq).padStart(10, '0')}.bin`);
    } catch (e) {
      add('public data', 'failed', `The data of ${label} could not be loaded: ${e.message}`);
      continue;
    }
    if (!br.ok) await drain(br);
    if (br.status === 403 || br.status === 404) {
      add('public data', 'pending', `The data of ${label} is not public yet. It is published once it is used up, usually within 20 minutes.`);
      continue;
    }
    if (!br.ok) {
      add('public data', 'failed', `The data of ${label} could not be loaded: the site answered ${br.status}`);
      continue;
    }
    const block = new Uint8Array(await br.arrayBuffer());
    const slice = block.slice(seg.offset, seg.offset + seg.length);
    const ok = (await sha256Hex(block)) === seg.block_sha256 && slice.length === part.length && slice.every((v, i) => v === part[i]);
    add('public data', ok ? 'ok' : 'failed', ok
      ? `The published ${label} holds these bytes at offset ${seg.offset}.`
      : `The published ${label} does not hold these bytes at the stated place.`);
  }
  if (offset !== data.length) add('segments', 'failed', "The proof's segments do not account for all of its bytes.");
  return new Report(proof.id, checks);
}
