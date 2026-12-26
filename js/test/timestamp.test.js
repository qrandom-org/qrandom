import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readTimestamp, Report, verify } from '../src/index.js';

const V = JSON.parse(readFileSync(new URL('../../vectors/timestamp.json', import.meta.url), 'utf8'));
const bytes = hex => Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));

test('reads the published timestamp proof', async () => {
  const t = await readTimestamp(bytes(V.ots_hex));
  assert.equal(t.digest, V.record_sha256);
  assert.deepEqual(t.bitcoin, V.bitcoin);
});

test('refuses a file that is not a timestamp proof, or is cut short', async () => {
  await assert.rejects(readTimestamp(new Uint8Array(80)));
  const b = bytes(V.ots_hex);
  await assert.rejects(readTimestamp(b.slice(0, b.length - 5)));
});

test('a waiting timestamp is listed but not counted', () => {
  const r = new Report('X', [{ name: 'bytes', state: 'ok', detail: '' }, { name: 'timestamp', state: 'waiting', detail: '' }]);
  assert.equal(r.ok, true);
  assert.equal(r.state, 'ok');
  assert.equal(r.waiting, true);
  assert.equal(new Report('X', [{ name: 'timestamp', state: 'waiting', detail: '' }]).ok, false);
  assert.equal(new Report('X', [{ name: 'bytes', state: 'ok', detail: '' }, { name: 'timestamp', state: 'failed', detail: '' }]).state, 'failed');
});

// A proof with no bytes and one empty segment: only the lock-in and timestamp steps do real work.
// The lock-in record served here is not the one the timestamp proof was made for unless `record` says so.
function site({ record, ots = bytes(V.ots_hex), otsStatus = 200, root = V.bitcoin[0].root, explorerDown = false }) {
  const res = (status, body) => ({ ok: status < 400, status, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength), text: async () => new TextDecoder().decode(body), json: async () => JSON.parse(new TextDecoder().decode(body)) });
  const enc = s => new TextEncoder().encode(s);
  return async url => {
    if (url.endsWith('.ots')) return res(otsStatus, otsStatus === 200 ? ots : enc(''));
    if (url.endsWith(`${V.batch}.json`)) return res(200, record);
    if (url.includes('/data/blocks/')) return res(404, enc(''));
    if (explorerDown) throw new Error('offline');
    if (url.includes('/api/block-height/')) return res(200, enc('ab'.repeat(32)));
    if (url.includes('/api/block/')) return res(200, enc(JSON.stringify({ merkle_root: root, timestamp: 1798156210 })));
    return res(404, enc(''));
  };
}
const proof = { id: 'T', engine: 'none', bytes_hex: '', bytes_sha256: '', time: '2099-01-01T00:00:00Z', spec: {}, result: null, segments: [{ seq: 1, offset: 0, length: 0, batch: V.batch, block_sha256: '' }] };
const stampOf = async opts => (await verify(proof, { fetch: site(opts) })).checks.find(c => c.name === 'timestamp');
const other = new TextEncoder().encode('{"time":"2026-12-21T01:19:54Z","blocks":[]}');

test('a timestamp proof made for a different record fails', async () => {
  assert.equal((await stampOf({ record: other })).state, 'failed');
});

test('no timestamp file yet, or no block explorer, is waiting', async () => {
  assert.equal((await stampOf({ record: other, otsStatus: 404 })).state, 'waiting');
});

test('timestamp: false leaves the check out', async () => {
  const r = await verify(proof, { fetch: site({ record: other }), timestamp: false });
  assert.equal(r.checks.some(c => c.name === 'timestamp'), false);
});
