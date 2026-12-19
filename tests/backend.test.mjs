// API v0.10's storage contract (site/api/latest/backend.mjs): the shape check, the memory backend, and the
// contract's behaviour run on it (tests/backend-contract.mjs; each later backend adds its own line).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBackend, memoryBackend, BackendError, BACKEND_CODES, BACKEND_FIELDS, checkRows, docText } from '../site/api/latest/backend.mjs';
import { backendContract } from './backend-contract.mjs';

backendContract('memory backend', () => memoryBackend());

test('checkBackend refuses an object missing any part of the contract', () => {
  const good = memoryBackend();
  assert.equal(checkBackend(good), good);
  for (const field of BACKEND_FIELDS) {
    const copy = Object.create(null);
    for (const f of BACKEND_FIELDS) if (f !== field) Object.defineProperty(copy, f, { value: good[f] });
    assert.throws(() => checkBackend(copy), TypeError, field);
  }
  assert.throws(() => checkBackend(null), TypeError);
  assert.throws(() => checkBackend({ ...good, id: 'Bad Id' }), TypeError);
  assert.throws(() => checkBackend({ ...good, label: ' ' }), TypeError);
});

test('two memory backends share nothing', async () => {
  const a = memoryBackend(), b = memoryBackend({ id: 'memory-b' });
  await a.connect(); await b.connect();
  await a.writeDoc('config', { a: 1 });
  assert.equal(await b.readDoc('config'), null);
  assert.equal(b.id, 'memory-b');
  assert.equal(a.needsSignIn, false);
});

test('BackendError keeps only the contract\'s codes', () => {
  assert.equal(new BackendError('timeout', 'x').code, 'timeout');
  assert.throws(() => new BackendError('made-up', 'x'), TypeError); // review SC-R3: a typo is loud
  assert.equal(new BackendError('quota', 'x', { status: 429 }).status, 429);
  assert.ok(BACKEND_CODES.includes('changed'));
  assert.ok(!BACKEND_CODES.includes('busy')); // the queue replaces it (design section 4)
});

test('checkRows and docText return clean copies', () => {
  const src = [{ id: 'a', v: 'x' }];
  const out = checkRows(['id', 'v'], src);
  assert.notEqual(out[0], src[0]);
  assert.deepEqual(out, src);
  assert.equal(docText({ b: [1, 2], a: 'x' }), '{"b":[1,2],"a":"x"}');
  let deep = 'x';
  for (let i = 0; i < 40; i++) deep = [deep];
  assert.throws(() => docText(deep), (e) => e.code === 'bad_value');
});

test('docText refuses symbol keys and bounds values full of shared references (review SC-R2)', () => {
  assert.throws(() => docText({ a: 1, [Symbol('s')]: 2 }), (e) => e.code === 'bad_value');
  let v = 'x';
  for (let i = 0; i < 30; i++) v = { a: v, b: v }; // 2^30 paths, 31 distinct objects
  const started = Date.now();
  assert.throws(() => docText(v), (e) => e.code === 'bad_value');
  assert.ok(Date.now() - started < 2000);
});

test('checkRows reads each cell once (review nit)', () => {
  let reads = 0;
  const row = { id: 'a' };
  Object.defineProperty(row, 'v', { enumerable: true, get() { reads++; return reads === 1 ? 'ok' : 7; } });
  assert.deepEqual(checkRows(['id', 'v'], [row]), [{ id: 'a', v: 'ok' }]);
  assert.equal(reads, 1);
});
