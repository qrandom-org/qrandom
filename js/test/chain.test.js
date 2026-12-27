import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chainCheck } from '../src/verify.js';

const REC = new TextEncoder().encode('{"batch": "20270101-000000", "blocks": []}');
const FP = createHash('sha256').update(REC).digest('hex');
const site = files => async url => {
  const path = url.split('example.test')[1];
  return path in files ? new Response(typeof files[path] === 'string' ? files[path] : JSON.stringify(files[path]), { status: 200 }) : new Response('', { status: 404 });
};
// a site where 20270101-000000 is from before the chain: the next batch has no prev, and a list seals the earlier ones
const older = ({ listFp, held = FP } = {}) => {
  const list = JSON.stringify({ v: 1, through: '20270101-000130', n: 2, files: [['20270101-000000', held], ['20270101-000130', 'a'.repeat(64)]] });
  return { '/data/commit/day/20270101.json': { batches: ['20270101-000000', '20270101-000130', '20270101-000300'].map(batch => ({ batch })) },
    '/data/commit/20270101-000130.json': { blocks: [] }, '/data/commit/anchor.json': list,
    '/data/commit/20270101-000300.json': { prev: { batch: '20270101-000130', sha256: 'b'.repeat(64) }, anchor: { sha256: listFp || createHash('sha256').update(list).digest('hex') } } };
};
const day = (...ids) => ({ day: ids[0].slice(0, 8), batches: ids.map(batch => ({ batch })) });
const run = files => chainCheck('20270101-000000', REC, { base: 'https://example.test', f: site(files) });

test('sealed by the next batch', async () => {
  const [state] = await run({ '/data/commit/day/20270101.json': day('20270101-000000', '20270101-000130'),
    '/data/commit/20270101-000130.json': { prev: { batch: '20270101-000000', sha256: FP } } });
  assert.equal(state, 'ok');
});
test('the next batch can be on a later day', async () => {
  const [state] = await run({ '/data/commit/day/20270101.json': day('20270101-000000'),
    '/data/commit/recent.json': { days: [{ day: '20270101' }, { day: '20270103' }] },
    '/data/commit/day/20270103.json': day('20270103-000500'),
    '/data/commit/20270103-000500.json': { prev: { batch: '20270101-000000', sha256: FP } } });
  assert.equal(state, 'ok');
});
test('a changed record fails', async () => {
  const [state] = await run({ '/data/commit/day/20270101.json': day('20270101-000000', '20270101-000130'),
    '/data/commit/20270101-000130.json': { prev: { batch: '20270101-000000', sha256: '0'.repeat(64) } } });
  assert.equal(state, 'failed');
});
test('the newest batch waits', async () => {
  const [state] = await run({ '/data/commit/day/20270101.json': day('20270101-000000'), '/data/commit/recent.json': { days: [{ day: '20270101' }] } });
  assert.equal(state, 'waiting');
});
test('a batch from before the chain waits', async () => {
  const [state, detail] = await run({ '/data/commit/day/20270101.json': day('20270101-000000', '20270101-000130'), '/data/commit/20270101-000130.json': { blocks: [] } });
  assert.equal(state, 'waiting');
  assert.match(detail, /before/);
});
test('an earlier batch is sealed by the list', async () => {
  const [state, detail] = await run(older());
  assert.equal(state, 'ok');
  assert.match(detail, /older than the chain/);
});
test('a changed list fails', async () => { assert.equal((await run(older({ listFp: '0'.repeat(64) })))[0], 'failed'); });
test('a changed earlier record fails', async () => { assert.equal((await run(older({ held: '0'.repeat(64) })))[0], 'failed'); });
test('lists that cannot be read wait', async () => {
  assert.equal((await run({}))[0], 'waiting');
});
