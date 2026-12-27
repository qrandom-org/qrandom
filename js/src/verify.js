// Check a QRandom proof without trusting the service that issued it.
//
// A proof records the request, the random bytes it used and where those bytes sit in the
// published stream. Checking it means:
//   1. the bytes still match their fingerprint,
//   2. re-running the open mapping code on those bytes gives the same result,
//   3. the block the bytes came from had its fingerprint published before the draw,
//   4. the published block really holds those bytes at the stated place.
//   5. the published fingerprints were timestamped in the Bitcoin blockchain, so the date in
//      step 3 is not only the service's word.
// Steps 3 and 4 read public files from the site. Step 4 can be "pending": a block is published
// once the service has finished using it, usually within 20 minutes.
// Step 5 reads the batch's OpenTimestamps proof from the site and one block header from a public
// Bitcoin block explorer. It is "waiting" until the timestamp reaches Bitcoin (a few hours after
// the batch is committed) or when the explorer cannot be reached. A waiting step is not counted:
// it never turns a good report into a failed or pending one. Pass timestamp: false to skip it.
//   6. the batch committed next carries the fingerprint of this batch's lock-in record (its "prev"
//      entry), so the record cannot be changed or removed without the next one failing to match.
// Step 6 reads only files from the site. It is "waiting", and not counted, for the newest batch
// (nothing follows it yet). A batch committed before the records were chained is looked up in the
// list of earlier records (data/commit/anchor.json), whose fingerprint the first chained batch
// carries. Pass chain: false to skip it.

import { ByteSource, ENGINE_VERSION, hexToBytes, run, sha256Hex } from './engine.js';
import { readTimestamp } from './ots.js';

export const SITE = 'https://www.qrandom.org';
export const EXPLORER = 'https://mempool.space';
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['S', 'H', 'D', 'C'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const drain = r => r.arrayBuffer().catch(() => {});   // read an answer we will not use, so the connection is released

/**
 * The outcome of checking a proof: state is "ok", "pending" (nothing failed, data not public yet) or "failed".
 * A check in the "waiting" state (the Bitcoin timestamp before it can be confirmed, or the link from the next batch
 * before there is one) is listed but not counted.
 */
export class Report {
  constructor(proofId, checks) { this.proofId = proofId; this.checks = checks; }
  get failed() { return this.checks.some(c => c.state === 'failed'); }
  get pending() { return !this.failed && this.checks.some(c => c.state === 'pending'); }
  get counted() { return this.checks.filter(c => c.state !== 'waiting'); }
  get waiting() { return this.checks.some(c => c.state === 'waiting'); }
  get ok() { return this.counted.length > 0 && this.counted.every(c => c.state === 'ok'); }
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

// ---- fixed rules for the gaussian, seed, assign and UUID v7 answers (SPEC.md, "Shaping rules").
// Only + - * / and square root on doubles, in a fixed order, so every language gets the same bits.
const LN2 = 0.6931471805599453, HALF_PI = 1.5707963267948966, SQRT2 = 1.4142135623730951;
function lnUnit(n) {                    // natural log of n / 2^48, n from 1 to 2^48
  let m = n, e = -48;
  while (m >= 2) { m /= 2; e += 1; }
  if (m > SQRT2) { m /= 2; e += 1; }
  const s = (m - 1) / (m + 1), s2 = s * s;
  let acc = 0;
  for (let k = 25; k > 0; k -= 2) acc = acc * s2 + 1 / k;
  return e * LN2 + 2 * s * acc;
}
function sinSmall(x) { const x2 = x * x; let acc = 0; for (let k = 19; k > 1; k -= 2) acc = (acc + 1) * (-x2 / (k * (k - 1))); return x * (acc + 1); }
function cosSmall(x) { const x2 = x * x; let acc = 0; for (let k = 18; k > 0; k -= 2) acc = (acc + 1) * (-x2 / (k * (k - 1))); return acc + 1; }
function cosTurn(b) {                   // cos(2 * pi * b / 2^48), b from 0 to 2^48 - 1
  const Q = 2 ** 46, q = Math.floor(b / Q), t = (b - q * Q) / Q;
  const far = t > 0.5, a = (far ? 1 - t : t) * HALF_PI;
  const c = far ? sinSmall(a) : cosSmall(a), s = far ? cosSmall(a) : sinSmall(a);
  return [c, -s, -c, s][q];
}
function gaussianFrom(r, mean, sd, places) {
  const p = 10 ** places, out = [];
  for (let i = 0; i + 1 < r.length; i += 2) out.push(Math.floor((mean + sd * (Math.sqrt(-2 * lnUnit(r[i] + 1)) * cosTurn(r[i + 1]))) * p + 0.5) / p);
  return out;
}
function seedFrom(r, bits) {
  let v = 0n;
  for (const b of r) v = (v << 8n) | BigInt(b);
  v >>= BigInt(8 * r.length - bits);
  return { seed: v.toString(), hex: v.toString(16).padStart(Math.ceil(bits / 4), '0'), bits };
}
function uuid7From(b, ms) {
  const x2 = v => v.toString(16).padStart(2, '0');
  const h = ms.toString(16).padStart(12, '0') + x2(0x70 | (b[0] & 0x0f)) + x2(b[1]) + x2(0x80 | (b[2] & 0x3f)) + b.slice(3, 10).map(x2).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function assignFrom(r, ids, arms, ratio, block) {
  const unit = ratio.flatMap((w, a) => Array(w).fill(a)), slots = Array.from({ length: block }, (_, k) => unit[k % unit.length]);
  const counts = Object.fromEntries(arms.map(a => [a, 0]));
  const assignments = ids.map((who, p) => { const arm = arms[slots[r[Math.floor(p / block)][p % block]]]; counts[arm] += 1; return [who, arm]; });
  return { assignments, counts };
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
        if (String(c.format || '').startsWith('uuid7')) {
          const out = [];
          for (let k = 0; k < r.length; k += 10) out.push(uuid7From(r.slice(k, k + 10), c.ms));
          return Number.isInteger(c.ms) ? out.sort() : null;
        }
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
      case 'gaussian': return typeof c.mean === 'number' && typeof c.sd === 'number' && Number.isInteger(c.places) ? gaussianFrom(r, c.mean, c.sd, c.places) : null;
      case 'seed': return Number.isInteger(c.bits) ? seedFrom(r, c.bits) : null;
      case 'assign': {
        const ids = Array.isArray(c.items) ? c.items : Number.isInteger(c.n) ? Array.from({ length: c.n }, (_, i) => i + 1) : null;
        return ids && Array.isArray(c.arms) && Array.isArray(c.ratio) && c.block > 0 ? assignFrom(r, ids, c.arms, c.ratio, c.block) : null;
      }
      default: return null;
    }
  } catch (_) {
    return null;
  }
}

// Step 5 for one batch: its lock-in record (the raw bytes of the commit file) against the Bitcoin blockchain.
async function timestampCheck(batch, record, { base, f, explorer }) {
  const waiting = detail => ['waiting', detail];
  let stamp;
  try {
    const r = await f(`${base}/data/commit/${batch}.ots`);
    if (r.status === 403 || r.status === 404) { await drain(r); return waiting(`Batch ${batch} has no outside timestamp yet. One is requested when a batch is committed.`); }
    if (!r.ok) { await drain(r); return waiting(`The timestamp proof of batch ${batch} could not be loaded: the site answered ${r.status}.`); }
    stamp = await readTimestamp(new Uint8Array(await r.arrayBuffer()));
  } catch (e) {
    return waiting(`The timestamp proof of batch ${batch} could not be read: ${e.message}.`);
  }
  if (stamp.digest !== await sha256Hex(record)) return ['failed', `The timestamp proof published for batch ${batch} does not start from its lock-in record.`];
  if (!stamp.bitcoin.length) return waiting(`The lock-in record of batch ${batch} has been sent for an outside timestamp. It reaches the Bitcoin blockchain a few hours after the batch is committed.`);
  const { height, root } = stamp.bitcoin[0];
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const hr = await f(`${explorer}/api/block-height/${height}`, { signal: ctl.signal });
    const hash = (await hr.text()).trim();
    if (!hr.ok || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('no such block');
    const br = await f(`${explorer}/api/block/${hash}`, { signal: ctl.signal });
    const block = await br.json();
    if (!br.ok || !block || typeof block.merkle_root !== 'string') throw new Error('no block header');
    if (block.merkle_root !== root) return ['failed', `The timestamp proof of batch ${batch} ends in ${root}, which is not the root in the header of Bitcoin block ${height} (${block.merkle_root}).`];
    const mined = Number.isFinite(block.timestamp) ? ` mined at ${new Date(block.timestamp * 1000).toISOString().replace('.000Z', 'Z')}` : '';
    return ['ok', `The lock-in record of batch ${batch} is in Bitcoin block ${height},${mined || ' whose header carries the value the proof ends in'}.`];
  } catch (e) {
    return waiting(`The timestamp proof of batch ${batch} ends in Bitcoin block ${height}, but the block explorer (${explorer}) could not be reached to compare it: ${e.name === 'AbortError' ? 'no answer in time' : e.message}.`);
  } finally {
    clearTimeout(timer);
  }
}

// The id of the batch committed after this one, null when there is none yet. Read from the published day lists.
async function nextBatch(batch, base, f) {
  const dayList = async day => {
    const r = await f(`${base}/data/commit/day/${day}.json`);
    if (r.status === 403 || r.status === 404) { await drain(r); return []; }
    if (!r.ok) { await drain(r); throw new Error(`the site answered ${r.status}`); }
    return ((await r.json()).batches || []).map(b => b.batch).sort();
  };
  const day = batch.slice(0, 8), here = await dayList(day), i = here.indexOf(batch);
  if (i < 0) return null;
  if (i < here.length - 1) return here[i + 1];
  const r = await f(`${base}/data/commit/recent.json`);
  if (!r.ok) { await drain(r); throw new Error(`the site answered ${r.status}`); }
  const later = ((await r.json()).days || []).map(d => d.day).filter(d => d > day).sort()[0];
  return later ? ((await dayList(later))[0] || null) : null;
}

// A batch from before the chain: its record must be in the list of earlier records that the first chained batch carries.
async function sealedByList(batch, record, { base, f }) {
  const older = ['waiting', `Batch ${batch} was committed before lock-in records were chained. It rests on its own timestamp.`];
  let raw, list, first, head;
  try {
    const r = await f(`${base}/data/commit/anchor.json`);
    if (r.status === 403 || r.status === 404) { await drain(r); return older; }
    if (!r.ok) { await drain(r); throw new Error(`the site answered ${r.status}`); }
    raw = new Uint8Array(await r.arrayBuffer());
    list = JSON.parse(new TextDecoder().decode(raw));
    first = await nextBatch(list.through, base, f);
    if (first === null) return older;
    const h = await f(`${base}/data/commit/${first}.json`);
    if (!h.ok) { await drain(h); throw new Error(`the site answered ${h.status}`); }
    head = await h.json();
  } catch (e) {
    return ['waiting', `The list of earlier lock-in records could not be read: ${e.message}.`];
  }
  if (!head.anchor) return older;
  if (head.anchor.sha256 !== await sha256Hex(raw) || !head.prev || head.prev.batch !== list.through) return ['failed', `The list of earlier lock-in records does not match the fingerprint that batch ${first}, the first in the chain, carries.`];
  const row = (list.files || []).find(x => x[0] === batch);
  if (row && row[1] === await sha256Hex(record)) return ['ok', `Batch ${batch} is older than the chain. Its lock-in record is in the list of the ${list.n} earlier records, and batch ${first}, the first in the chain, carries that list's fingerprint.`];
  return ['failed', `The list of earlier lock-in records does not hold the fingerprint of batch ${batch} as published now.`];
}

// Step 6 for one batch: the next batch's lock-in record must carry this record's SHA-256.
export async function chainCheck(batch, record, { base, f }) {
  let next, prev;
  try {
    next = await nextBatch(batch, base, f);
    if (next === null) return ['waiting', `No later batch has sealed the lock-in record of batch ${batch} yet. The next batch is committed within minutes.`];
    const r = await f(`${base}/data/commit/${next}.json`);
    if (!r.ok) { await drain(r); throw new Error(`the site answered ${r.status}`); }
    prev = (await r.json()).prev;
  } catch (e) {
    return ['waiting', `The batch after ${batch} could not be read to check the link: ${e.message}.`];
  }
  if (!prev) return sealedByList(batch, record, { base, f });
  if (prev.batch === batch && prev.sha256 === await sha256Hex(record)) return ['ok', `The next batch, ${next}, carries the fingerprint of the lock-in record of batch ${batch}.`];
  return ['failed', `The next batch, ${next}, does not carry the fingerprint of the lock-in record of batch ${batch} as published now.`];
}

/**
 * Check a proof. `proof` is a proof id, a proof link or the proof object itself.
 * options.expect: the result the API gave you; one more check confirms it is what the proof produces.
 * options.timestamp: false skips the Bitcoin timestamp check, the only one that contacts a server
 * other than the site. options.explorer is the block explorer it asks (an Esplora-style API).
 * options.chain: false skips the check that the next batch carries this batch's fingerprint.
 * Resolves to a Report; report.ok is true only when every counted check passed.
 */
export async function verify(proof, { baseUrl = SITE, fetch: f = globalThis.fetch, expect, timestamp = true, explorer = EXPLORER, chain = true } = {}) {
  const base = baseUrl.replace(/\/+$/, '');
  const stamped = new Map();       // batch -> the raw bytes of its lock-in record, for the timestamp check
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
      const raw = new Uint8Array(await r.arrayBuffer());
      commit = JSON.parse(new TextDecoder().decode(raw));
      if (!stamped.has(seg.batch)) stamped.set(seg.batch, raw);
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
  if (timestamp) {
    for (const [batch, record] of stamped) {
      const [state, detail] = await timestampCheck(batch, record, { base, f, explorer: explorer.replace(/\/+$/, '') });
      add('timestamp', state, detail);
    }
  }
  if (chain) {
    for (const [batch, record] of stamped) {
      const [state, detail] = await chainCheck(batch, record, { base, f });
      add('chain', state, detail);
    }
  }
  return new Report(proof.id, checks);
}
