// resumeWithin (v0.6): a time limit for taking back a kept sign-in at page load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumeWithin, RESUME_SECONDS, MAX_RESUME_SECONDS } from '../site/api/latest/resume-within.mjs';
import * as api from '../site/js/api.mjs';

// Fake timers: each setTimeout is held until fire(); clearTimeout records the id.
function fakeTimers() {
  let next = 0;
  const live = new Map(), cleared = [], fired = [];
  return {
    live, cleared, fired,
    setTimeout(fn, ms) { const id = ++next; live.set(id, { fn, ms }); return id; },
    clearTimeout(id) { cleared.push(id); live.delete(id); },
    fire() { for (const [id, { fn }] of [...live]) { live.delete(id); fired.push(id); fn(); } },
  };
}
const deferred = () => { let resolve, reject; const promise = new Promise((y, n) => { resolve = y; reject = n; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test('resumeWithin: exported through the site\'s api.mjs, 8 seconds by default, at most 60', () => {
  assert.equal(api.resumeWithin, resumeWithin);
  assert.equal(RESUME_SECONDS, 8);
  assert.equal(MAX_RESUME_SECONDS, 60);
});

test('resumeWithin: an answer in time is what it resolves to, and the timer is cleared', async t => {
  const timers = fakeTimers();
  const who = { email: 'patient@example.org' };
  const late = t.mock.fn();
  const result = await resumeWithin(async () => who, { timers, onLate: late });
  assert.equal(result, who);
  assert.deepEqual(timers.cleared, [1]);
  assert.equal(timers.live.size, 0);
  assert.deepEqual(timers.fired, []);
  assert.equal(late.mock.callCount(), 0);
  // Nothing kept: null, as resume() gives it; undefined is null too.
  const none = fakeTimers();
  assert.equal(await resumeWithin(async () => null, { timers: none }), null);
  assert.equal(await resumeWithin(async () => undefined, { timers: none }), null);
  assert.deepEqual(none.cleared, [1, 2]);
});

test('resumeWithin: no answer in time gives null; the timer fired once and was cleared', async () => {
  const timers = fakeTimers();
  const pending = resumeWithin(() => new Promise(() => {}), { timers });
  assert.equal(timers.live.size, 1);
  assert.equal([...timers.live.values()][0].ms, 8000, 'an 8 s bound by default');
  timers.fire();
  assert.equal(await pending, null);
  assert.deepEqual(timers.fired, [1], 'fired once');
  assert.deepEqual(timers.cleared, [1], 'cleared after it fired too');
  const own = fakeTimers();
  resumeWithin(() => new Promise(() => {}), { timers: own, seconds: 2.5 });
  assert.equal([...own.live.values()][0].ms, 2500);
});

test('resumeWithin: a late answer is ignored; a late success goes to onLate only, once', async t => {
  const timers = fakeTimers();
  const answer = deferred();
  const late = t.mock.fn();
  const pending = resumeWithin(() => answer.promise, { timers, onLate: late });
  timers.fire();
  assert.equal(await pending, null);
  answer.resolve({ email: 'patient@example.org' });
  await flush();
  assert.equal(await pending, null, 'still null');
  assert.equal(late.mock.callCount(), 1);
  assert.deepEqual(late.mock.calls[0].arguments, [{ email: 'patient@example.org' }]);
  assert.deepEqual(timers.cleared, [1], 'cleared once only');
  // A late null, a late refusal or an onLate that throws: nothing happens.
  for (const end of [d => d.resolve(null), d => d.reject(new Error('offline'))]) {
    const tm = fakeTimers(), d = deferred(), quiet = t.mock.fn();
    const p = resumeWithin(() => d.promise, { timers: tm, onLate: quiet });
    tm.fire();
    end(d);
    await flush();
    assert.equal(await p, null);
    assert.equal(quiet.mock.callCount(), 0);
  }
  const tm = fakeTimers(), d = deferred();
  const p = resumeWithin(() => d.promise, { timers: tm, onLate: () => { throw new Error('page'); } });
  tm.fire();
  d.resolve({ email: 'x@example.org' });
  await flush();
  assert.equal(await p, null);
});

test('resumeWithin: a refusal or a throw gives null, never an error, and the timer is cleared', async () => {
  const timers = fakeTimers();
  assert.equal(await resumeWithin(() => Promise.reject(new Error('network')), { timers }), null);
  assert.equal(await resumeWithin(() => { throw new Error('busy'); }, { timers }), null);
  assert.deepEqual(timers.cleared, [1, 2]);
  assert.equal(timers.live.size, 0);
  assert.deepEqual(timers.fired, []);
});

test('resumeWithin: seconds must be a finite number above 0; more than 60 is cut to 60', () => {
  const timers = fakeTimers();
  for (const seconds of [0, -1, NaN, Infinity, -Infinity, '8', null]) {
    assert.throws(() => resumeWithin(async () => null, { timers, seconds }), RangeError, String(seconds));
  }
  assert.throws(() => resumeWithin(null, { timers }), TypeError);
  assert.throws(() => resumeWithin(async () => null, { timers, onLate: 'no' }), TypeError);
  assert.equal(timers.live.size, 0, 'no timer started for a refused call');
  resumeWithin(() => new Promise(() => {}), { timers, seconds: 600 });
  assert.equal([...timers.live.values()][0].ms, 60_000);
});

test('resumeWithin: the global timers by default, looked up at the call', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = resumeWithin(() => new Promise(() => {}), { seconds: 1 });
  t.mock.timers.tick(1000);
  assert.equal(await pending, null);
});

// v0.7: each call passes its own AbortSignal to resumeFn and aborts it when the time runs out, never otherwise.
test('resumeWithin v0.7: the time running out aborts the signal resumeFn was given, and it resolves null', async () => {
  const timers = fakeTimers();
  let given;
  const pending = resumeWithin(opts => { given = opts; return new Promise(() => {}); }, { timers });
  assert.ok(given.signal instanceof AbortSignal, 'resumeFn gets { signal }');
  assert.equal(given.signal.aborted, false, 'not aborted while the time runs');
  let heard = 0;
  given.signal.addEventListener('abort', () => { heard++; });
  timers.fire();
  assert.equal(given.signal.aborted, true, 'aborted when the time ran out');
  assert.equal(heard, 1, 'once');
  assert.equal(await pending, null);
  // A resumeFn that honours the signal (as the drive store does) settles null at once: nothing late, onLate never called.
  const tm = fakeTimers();
  const late = [];
  const honours = resumeWithin(({ signal }) => new Promise(resolve => signal.addEventListener('abort', () => resolve(null))), { timers: tm, onLate: v => late.push(v) });
  tm.fire();
  assert.equal(await honours, null);
  await flush();
  assert.deepEqual(late, []);
  // Each call has its own controller.
  const a = fakeTimers(), b = fakeTimers();
  const signals = [];
  resumeWithin(({ signal }) => { signals.push(signal); return new Promise(() => {}); }, { timers: a });
  resumeWithin(({ signal }) => { signals.push(signal); return new Promise(() => {}); }, { timers: b });
  assert.notEqual(signals[0], signals[1]);
  a.fire();
  assert.deepEqual(signals.map(s => s.aborted), [true, false]);
});

test('resumeWithin v0.7: an answer in time, a refusal or a throw never aborts the signal; a resumeFn that ignores it behaves as in v0.6', async t => {
  for (const answer of [async () => ({ email: 'patient@example.org' }), async () => null, () => Promise.reject(new Error('offline')), () => { throw new Error('busy'); }]) {
    const timers = fakeTimers();
    let signal;
    await resumeWithin(opts => { signal = opts.signal; return answer(); }, { timers });
    assert.equal(signal.aborted, false);
    assert.equal(timers.live.size, 0);
  }
  // Ignoring the signal: a late success still goes to onLate, once.
  const timers = fakeTimers(), d = deferred(), late = t.mock.fn();
  const pending = resumeWithin(() => d.promise, { timers, onLate: late });
  timers.fire();
  assert.equal(await pending, null);
  d.resolve({ email: 'patient@example.org' });
  await flush();
  assert.equal(late.mock.callCount(), 1);
});
