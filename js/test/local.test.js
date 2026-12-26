// The local secret helpers: the mixing stream and the shapes of what they build.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { codes, mixer, password, secretKey, SECRET_KINDS, SYMBOLS, token } from '../src/local.js';

const q = Uint8Array.from({ length: 64 }, (_, i) => i), loc = Uint8Array.from({ length: 32 }, (_, i) => 100 + i);

test('the stream is HMAC-SHA256(local, quantum + counter)', async () => {
  const want = n => createHmac('sha256', loc).update(Buffer.concat([Buffer.from(q), Buffer.from([0, 0, 0, 0, 0, 0, 0, n])])).digest();
  assert.deepEqual(Buffer.from(await mixer(q, loc).read(64)), Buffer.concat([want(0), want(1)]));
  assert.throws(() => mixer(new Uint8Array(8)));
});

test('below() stays in range and covers it', async () => {
  const m = mixer(q), seen = new Set();
  for (let i = 0; i < 4000; i++) { const v = await m.below(62); assert.ok(v >= 0 && v < 62); seen.add(v); }
  assert.equal(seen.size, 62);
  assert.ok(await m.below(1000) < 1000);
});

test('what the helpers build', async () => {
  const m = mixer(q);
  for (let i = 0; i < 50; i++) {
    const p = await password(m, { length: 4 });
    assert.ok(/[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && [...p].some(c => SYMBOLS.includes(c)), p);
  }
  assert.match(await password(m, { length: 30, symbols: false, exclude: 'l1O0' }), /^[a-km-zA-NP-Z2-9]{30}$/);
  assert.match(await token(m), /^[0-9a-f]{64}$/);
  assert.match(await token(m, { bytes: 24, format: 'base64url', prefix: 'sk_' }), /^sk_[A-Za-z0-9_-]{32}$/);
  assert.match(await token(m, { format: 'base62' }), /^[0-9A-Za-z]{43}$/);
  assert.equal((await secretKey(m, 'django')).length, 50);
  assert.match(await secretKey(m, 'rails'), /^[0-9a-f]{128}$/);
  assert.equal(Buffer.from((await secretKey(m, 'laravel')).slice(7), 'base64').length, 32);
  for (const k of Object.keys(SECRET_KINDS)) assert.ok((await secretKey(m, k)).length >= 32, k);
  const cs = await codes(m, { count: 500, length: 8 });
  assert.equal(new Set(cs).size, 500);
  assert.ok(cs.every(c => /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/.test(c)));
  await assert.rejects(codes(m, { count: 1000, length: 4, chars: 'digits' }));
  await assert.rejects(password(m, { length: 2 }));
  await assert.rejects(secretKey(m, 'nope'));
});
