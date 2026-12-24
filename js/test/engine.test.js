// The engine must give the service's exact results on the shared test vectors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ByteSource, hexToBytes, run } from '../src/engine.js';

const vectors = JSON.parse(readFileSync(new URL('../../vectors/engine.json', import.meta.url), 'utf8'));

test('engine matches the shared vectors', () => {
  assert.ok(vectors.length > 100);
  for (const v of vectors) {
    const data = hexToBytes(v.bytes_hex);
    const src = new ByteSource(data);
    assert.deepEqual(run(v.spec, src), v.result);
    assert.equal(src.used, data.length);
  }
});

test('running out of bytes throws', () => {
  assert.throws(() => run({ op: 'ints', lo: 1, hi: 6, count: 5, unique: false }, new ByteSource(hexToBytes('01'))));
});
