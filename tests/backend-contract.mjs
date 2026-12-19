// The storage contract's behaviour, as tests any backend must pass (API v0.10, site/api/latest/backend.mjs).
// backendContract(title, make) registers them; make() -> a fresh, empty backend (async allowed). A new backend proves
// itself by adding one line to a test file: backendContract('local (stand-in)', () => localBackend(...)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBackend, BackendError, BACKEND_CODES, MAX_CELL, MAX_DOC_BYTES } from '../site/api/latest/backend.mjs';

const COLS = ['response_id', 'saved_at', 'q1'];
const row = (id, q1 = 'enc3:x') => ({ response_id: id, saved_at: '2026-12-19T10:00:00.000Z', q1 });
const code = (c) => (err) => err instanceof BackendError && err.code === c;

export function backendContract(title, make) {
  const open = async () => { const b = checkBackend(await make()); await b.connect({ interactive: false }); return b; };

  test(`${title}: shape, and nothing works before connect()`, async () => {
    const b = checkBackend(await make());
    assert.equal(b.connected, false);
    await assert.rejects(b.readDoc('config'), code('not_connected'));
    await assert.rejects(b.table('checks', COLS).list(), code('not_connected'));
    await b.connect({ interactive: false });
    assert.equal(b.connected, true);
    const w = b.where();
    assert.equal(typeof w.place, 'string');
    assert.equal(typeof w.detail, 'string');
    assert.ok(w.detail.length > 10);
  });

  test(`${title}: documents read back as written, with versions that move`, async () => {
    const b = await open();
    assert.equal(await b.readDoc('config'), null);
    const one = await b.writeDoc('config', { version: 1, list: [1, 'two', null, true], nested: { a: 'b' } });
    const read = await b.readDoc('config');
    assert.deepEqual(read.value, { version: 1, list: [1, 'two', null, true], nested: { a: 'b' } });
    assert.equal(read.version, one.version);
    const two = await b.writeDoc('config', { version: 2 });
    assert.notEqual(two.version, one.version);
    read.value.version = 99; // a copy, not the kept value
    assert.deepEqual((await b.readDoc('config')).value, { version: 2 });
    assert.equal(await b.removeDoc('config'), true);
    assert.equal(await b.removeDoc('config'), false);
    assert.equal(await b.readDoc('config'), null);
  });

  test(`${title}: writeDoc refuses with 'changed' when another writer came first`, async () => {
    const b = await open();
    await b.writeDoc('devices', { n: 1 }, { expect: null });
    await assert.rejects(b.writeDoc('devices', { n: 2 }, { expect: null }), code('changed'));
    const { version } = await b.readDoc('devices');
    const next = await b.writeDoc('devices', { n: 2 }, { expect: version });
    await assert.rejects(b.writeDoc('devices', { n: 3 }, { expect: version }), code('changed'));
    await b.writeDoc('devices', { n: 3 }, { expect: next.version });
    assert.deepEqual((await b.readDoc('devices')).value, { n: 3 });
  });

  test(`${title}: names and values outside the rules are refused`, async () => {
    const b = await open();
    for (const name of ['', 'Config', 'a b', '../x', 'x/y', '-x', 'a'.repeat(65), 3]) {
      await assert.rejects(b.readDoc(name), code('bad_name'), String(name));
    }
    for (const value of [undefined, () => 1, NaN, { a: Infinity }, { d: new Date(0) }, [undefined], new Map()]) {
      await assert.rejects(b.writeDoc('x', value), code('bad_value'));
    }
    await assert.rejects(b.writeDoc('x', { s: 'a'.repeat(MAX_DOC_BYTES) }), code('bad_value'));
    assert.equal(await b.readDoc('x'), null);
    for (const cols of [[], ['a', 'a'], ['A'], ['ok', 3], 'abc']) assert.throws(() => b.table('t', cols), code('bad_columns'));
    assert.throws(() => b.table('T', COLS), code('bad_name'));
  });

  test(`${title}: a table is made on its first append and lists rows oldest first, as copies`, async () => {
    const b = await open();
    const t = b.table('checks', COLS);
    assert.equal(await t.find(), null);
    assert.deepEqual(await t.list(), []);
    const first = await t.append([row('r1'), row('r2', '')]);
    assert.equal(first.added, 2);
    assert.equal(typeof first.id, 'string');
    assert.equal(await t.find(), first.id);
    await t.append([row('r3')]);
    const rows = await t.list();
    assert.deepEqual(rows.map((r) => r.response_id), ['r1', 'r2', 'r3']);
    assert.equal(rows[1].q1, '');
    rows[0].q1 = 'changed';
    assert.equal((await t.list())[0].q1, 'enc3:x');
    assert.equal(await b.table('checks', COLS).find(), first.id); // a second handle finds the same table
  });

  test(`${title}: appends are all or nothing`, async () => {
    const b = await open();
    const t = b.table('checks', COLS);
    await t.append([row('r1')]);
    const bad = [
      [[row('r2'), { response_id: 'r3', saved_at: 'x' }], 'bad_row'],
      [[row('r2'), { ...row('r3'), extra: '1' }], 'bad_row'],
      [[row('r2'), { ...row('r3'), q1: 7 }], 'bad_row'],
      [[row('r2'), row('r2')], 'bad_row'],
      [[row('r2'), row('bad id')], 'bad_row'],
      [[row('r2'), row('r3', 'x'.repeat(MAX_CELL + 1))], 'bad_row'],
      [[], 'bad_row'],
      [[row('r2'), row('r1')], 'duplicate_row'],
    ];
    for (const [rows, c] of bad) await assert.rejects(t.append(rows), code(c));
    assert.deepEqual((await t.list()).map((r) => r.response_id), ['r1']);
    await t.append([row('r2', 'x'.repeat(MAX_CELL))]);
  });

  test(`${title}: remove takes rows named exactly once, or none`, async () => {
    const b = await open();
    const t = b.table('checks', COLS);
    await assert.rejects(t.remove(['r1']), code('missing_row'));
    await t.append([row('r1'), row('r2'), row('r3')]);
    await assert.rejects(t.remove(['r1', 'nope']), code('missing_row'));
    await assert.rejects(t.remove(['r1', 'r1']), code('bad_row'));
    await assert.rejects(t.remove([]), code('bad_row'));
    assert.equal((await t.list()).length, 3);
    assert.equal(await t.remove(['r3', 'r1']), 2);
    assert.deepEqual((await t.list()).map((r) => r.response_id), ['r2']);
  });

  test(`${title}: review SC tests: stale version after remove, failed first append, missing id after reopen`, async () => {
    const b = await open();
    const { version } = await b.writeDoc('config', { a: 1 });
    await b.removeDoc('config');
    await assert.rejects(b.writeDoc('config', { a: 2 }, { expect: version }), code('changed'));
    assert.equal(await b.readDoc('config'), null);
    const t = b.table('checks', COLS);
    await assert.rejects(t.append([row('r1'), { ...row('r2'), q1: 1 }]), code('bad_row'));
    assert.equal(await t.find(), null);
    await t.append([row('r1'), row('r2')]);
    await t.reopen();
    await assert.rejects(t.remove(['r1', 'gone']), code('missing_row'));
    assert.deepEqual((await t.list()).map((r) => r.response_id), ['r1', 'r2']);
  });

  test(`${title}: a table kept with other columns is refused, not mixed`, async () => {
    const b = await open();
    await b.table('checks', COLS).append([row('r1')]);
    const other = b.table('checks', ['response_id', 'saved_at', 'q2']);
    await assert.rejects(other.list(), code('columns_differ'));
    await assert.rejects(other.append([{ response_id: 'r2', saved_at: 'x', q2: 'y' }]), code('columns_differ'));
    assert.equal((await b.table('checks', COLS).list()).length, 1);
  });

  test(`${title}: reopen() names the table`, async () => {
    const b = await open();
    const t = b.table('pains', COLS);
    assert.deepEqual(await t.reopen(), { id: null, changed: false });
    const { id } = await t.append([row('p1')]);
    const again = await t.reopen();
    assert.equal(again.id, id);
    assert.equal(again.changed, false);
  });

  test(`${title}: inspect() gives names and sizes, never contents`, async () => {
    const b = await open();
    await b.writeDoc('data-key', { secret: 'synthetic-not-a-key' });
    await b.table('checks', COLS).append([row('r1'), row('r2')]);
    const seen = await b.inspect();
    assert.equal(seen.backend, b.id);
    assert.deepEqual(seen.documents.map((d) => d.name), ['data-key']);
    assert.ok(seen.documents[0].bytes > 0);
    assert.deepEqual(seen.tables.map((t) => [t.name, t.rows, t.columns]), [['checks', 2, COLS]]);
    assert.ok(!JSON.stringify(seen).includes('synthetic-not-a-key'));
    assert.ok(!JSON.stringify(seen).includes('enc3:x'));
  });

  test(`${title}: an aborted call fails with 'aborted' and changes nothing`, async () => {
    const b = await open();
    const signal = AbortSignal.abort();
    await assert.rejects(b.writeDoc('config', { a: 1 }, { signal }), code('aborted'));
    await assert.rejects(b.table('checks', COLS).append([row('r1')], { signal }), code('aborted'));
    await assert.rejects(b.readDoc('config', { signal }), code('aborted'));
    assert.equal(await b.readDoc('config'), null);
    assert.equal(await b.table('checks', COLS).find(), null);
  });

  test(`${title}: erase() removes everything; disconnect() keeps what is kept`, async () => {
    const b = await open();
    await b.writeDoc('config', { a: 1 });
    await b.table('checks', COLS).append([row('r1')]);
    await b.disconnect();
    assert.equal(b.connected, false);
    await assert.rejects(b.readDoc('config'), code('not_connected'));
    await b.connect({ interactive: false });
    assert.deepEqual((await b.readDoc('config')).value, { a: 1 });
    await b.erase();
    assert.equal(await b.readDoc('config'), null);
    assert.deepEqual(await b.table('checks', COLS).list(), []);
    assert.deepEqual((await b.inspect()).tables, []);
  });

  test(`${title}: every error code is one of the contract's`, async () => {
    const b = await open();
    const seen = [];
    for (const p of [b.readDoc('X'), b.writeDoc('x', NaN), b.table('t', COLS).remove(['nope'])]) {
      try { await p; } catch (err) { seen.push(err.code); }
    }
    assert.equal(seen.length, 3);
    for (const c of seen) assert.ok(BACKEND_CODES.includes(c), c);
  });
}
