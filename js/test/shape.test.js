// Rebuilding an API answer from a proof, and catching a proof that was changed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { shape, verify } from '../src/index.js';

const proof = (tool, spec, result, ctx = null, hex = '') => ({
  id: 'TEST', v: 1, engine: 'qr-engine/1', time: '2026-01-01T00:00:00.000Z', tool, spec, ctx, result,
  bytes_hex: hex, bytes_sha256: createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex'), segments: [],
});
const ints = { op: 'ints', lo: 0, hi: 9, count: 1, unique: false };

test('shapes', () => {
  assert.deepEqual(shape(proof('api-coin', ints, [1, 0])), ['heads', 'tails']);
  assert.deepEqual(shape(proof('api-dice', {}, [[3, 4], [20]])), { rolls: [[3, 4], [20]], total: 27 });
  assert.deepEqual(shape(proof('api-pick', ints, [2, 0], { items: ['a', 'b', 'c'] })), ['c', 'a']);
  assert.deepEqual(shape(proof('api-strings', ints, [0, 1, 2, 2], { chars: 'xyz', length: 2 })), ['xy', 'zz']);
  assert.deepEqual(shape(proof('api-decimals', ints, [5, 123456], { places: 6 })), [0.000005, 0.123456]);
  assert.equal(shape(proof('api-bytes', ints, [0, 255], { format: 'hex' })), '00ff');
  assert.equal(shape(proof('api-bytes', ints, [0, 255], { format: 'base64' })), 'AP8=');
  assert.deepEqual(shape(proof('api-teams', ints, [3, 0, 2, 1], { items: [...'abcd'], teams: 2 })), { teams: [['d', 'c'], ['a', 'b']] });
  assert.deepEqual(shape(proof('api-cards', ints, [0, 13, 51, 62], { jokers: false })), ['AS', 'AH', 'KC', 'JS']);
  assert.deepEqual(shape(proof('api-cards', ints, [52, 53, 54], { jokers: true })), ['JOKER', 'JOKER', 'AS']);
  assert.deepEqual(shape(proof('api-sets', {}, [[5, 1], [9, 2]], { sort: true })), [[1, 5], [2, 9]]);
  assert.deepEqual(shape(proof('api-uuids', ints, Array.from({ length: 16 }, (_, i) => i), {})), ['00010203-0405-4607-8809-0a0b0c0d0e0f']);
});

test('shared vectors: gaussian, seed, assign, UUID version 7', () => {
  const { cases } = JSON.parse(readFileSync(new URL('../../vectors/shape.json', import.meta.url)));
  assert.ok(cases.length >= 16);
  for (const c of cases) assert.deepEqual(shape(proof(c.tool, {}, c.result, c.ctx)), c.want, c.tool);
});

test('weighted pick', () => {
  const ctx = { items: ['a', 'b'], weights: [1, 2], count: 2 };
  assert.deepEqual(shape(proof('api-pick', { op: 'ints', lo: 0, hi: 2, count: 3, unique: true }, [2, 1, 0], ctx)), ['b', 'a']);
  assert.deepEqual(shape(proof('api-pick', { op: 'ints', lo: 0, hi: 2, count: 2, unique: false }, [2, 2], ctx)), ['b', 'b']);
});

test('not an API call', () => {
  assert.equal(shape(proof('wheel', {}, 2)), null);
  assert.equal(shape(proof('api-pick', {}, [0], { items_count: 5000 })), null);
});

test('a changed proof fails', async () => {
  const good = proof('number', { op: 'ints', lo: 1, hi: 6, count: 1, unique: false }, [3], null, '02');
  const states = async (p, o) => Object.fromEntries((await verify(p, o)).checks.map(c => [c.name, c.state]));
  assert.equal((await states(good)).bytes, 'ok');
  assert.equal((await states(good)).rerun, 'ok');
  assert.equal((await states({ ...good, result: [4] })).rerun, 'failed');
  assert.equal((await states({ ...good, bytes_hex: '03' })).bytes, 'failed');
  assert.equal((await states({ ...good, engine: 'qr-engine/9' })).engine, 'failed');
  assert.equal((await states(good, { expect: [4] })).result, 'failed');
  assert.equal((await states(good, { expect: [3] })).result, 'ok');
  assert.ok((await verify(good)).failed);   // a proof that does not say where its bytes came from is not a pass
});
