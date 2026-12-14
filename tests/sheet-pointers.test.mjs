// The pointers of spreadsheets made on first use (the pains, a further sheet): races between tabs or devices, several
// pointer files of one name, a pointer changed under an open handle, a spreadsheet titled otherwise (review HC53), the
// demo twin's prefix and the one row check store.mjs and drive-store.mjs share. Fictional data only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle } from './helpers.mjs';
import { GoogleStore, DemoStore, createStore, sheetRowOk, oldestFirst, FIXED_COLUMNS } from '../site/api/latest/store.mjs';
import { createDataKey } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { savePains, listPains } from '../site/api/latest/pain-store.mjs';
import { config } from '../site/api/latest/config.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const profileQs = [
  { id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] },
  { id: 'age', type: 'number', min: 18, max: 120, step: 1 },
  { id: 'note', type: 'choice', options: [{ value: 'none' }, { value: 'brace' }], optional: true },
];
const row = (n, answers = { knee: 'left', age: 40 + n, note: null }) =>
  ({ id: `profile-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Test Person 01 (synthetic)', answers });
const PROFILE_FILE = 'health-check.sheet.profile.json';
const pointers = (fake, name) => [...fake.files].filter(([, f]) => f.name === name);

// Another tab or device of the same account: its own store and session, the same Google.
async function tab(fake, key, extra = {}) {
  const g = new GoogleStore({ clientId: config.clientId, ...extra }, { questions, env: fake.env });
  await g.signIn();
  await g.grantDrive();
  g.useKey(key);
  return g;
}

test('two first saves at once (two tabs): both adopt the oldest pointer, no row is lost, the other spreadsheet is reported', async () => {
  const fake = fakeGoogle();
  const { key } = await createDataKey();
  const a = await tab(fake, key), b = await tab(fake, key);
  const pa = a.openSheet('profile', profileQs), pb = b.openSheet('profile', profileQs);
  const [ra, rb] = await Promise.all([pa.save(row(1)), pb.save(row(2))]);
  assert.equal(pointers(fake, PROFILE_FILE).length, 2, 'the race happened: each tab wrote a pointer');
  assert.equal(ra.sheetId, rb.sheetId, 'both appended to the same spreadsheet');
  const oldest = oldestFirst(pointers(fake, PROFILE_FILE).map(([id, f]) => ({ id, createdTime: f.createdTime })))[0];
  assert.equal(JSON.parse(fake.files.get(oldest.id).content).spreadsheetId, ra.sheetId, 'the oldest pointer names it');
  const unused = [ra.unused, rb.unused].filter(Boolean);
  assert.equal(unused.length, 1, 'one spreadsheet was made in vain, and said so');
  assert.notEqual(unused[0], ra.sheetId);
  assert.deepEqual([...a.unusedSheets, ...b.unusedSheets], [{ file: PROFILE_FILE, spreadsheetId: unused[0] }]);
  assert.equal(fake.sheets.get(unused[0]).length, 1, 'nothing written to it but its header; nothing trashed');
  for (const p of [pa, pb, (await tab(fake, key)).openSheet('profile', profileQs)]) {
    assert.deepEqual((await p.list()).map(r => r.id).sort(), ['profile-1', 'profile-2'], 'every tab lists both rows');
  }
  // Later saves from either tab go on to the same spreadsheet.
  await pa.save(row(3));
  await pb.save(row(4));
  assert.equal(fake.sheets.get(ra.sheetId).length, 5);
});

test('two first pains saves at once: one pains spreadsheet holds both', async () => {
  const fake = fakeGoogle();
  const { key } = await createDataKey();
  const a = await tab(fake, key), b = await tab(fake, key);
  const [ia, ib] = await Promise.all([a.painSheetId(true), b.painSheetId(true)]);
  assert.equal(ia, ib);
  assert.equal(pointers(fake, 'health-check-pains-config.json').length, 2);
  assert.equal(a.unusedSheets.length + b.unusedSheets.length, 1);
  await a.appendPainRows(ia, [{ check_id: 'c1', saved_at: '2026-12-14T10:00:00.000Z', entry: 'x', area: 'x', level: 'x', kind: 'x' }]);
  assert.equal((await b.readPainRows(await b.painSheetId(false))).length, 1);
});

test('several pointer files of one name: the oldest wins, by created time then id, whatever order Drive lists them in', async () => {
  const fake = fakeGoogle();
  const { key } = await createDataKey();
  const g = await tab(fake, key);
  const header = ['_row', ...FIXED_COLUMNS, 'knee', 'age', 'note'];
  for (const id of ['synthetic-sheet-older', 'synthetic-sheet-newer', 'synthetic-sheet-tie']) {
    fake.sheets.set(id, [header]);
    fake.titles.set(id, 'Health check profile');
  }
  const pointer = (spreadsheetId, createdTime) => ({ name: PROFILE_FILE, parents: ['appDataFolder'], createdTime,
    content: JSON.stringify({ version: 1, spreadsheetId, sheet: 'profile' }) });
  // Listed newest first by the stand-in; the older file has the larger id, so id order alone would pick the newer.
  fake.files.set('zz-older', pointer('synthetic-sheet-older', '2026-12-14T08:00:00.000Z'));
  fake.files.set('aa-newer', pointer('synthetic-sheet-newer', '2026-12-14T08:00:01.000Z'));
  const profile = g.openSheet('profile', profileQs);
  assert.equal(await profile.find(), 'synthetic-sheet-older');
  await profile.save(row(1));
  assert.equal(fake.sheets.get('synthetic-sheet-older').length, 2, 'written to the oldest');
  assert.equal(fake.sheets.get('synthetic-sheet-newer').length, 1);
  // The same created time: the smaller id wins, in every session.
  fake.files.set('aa-tie', pointer('synthetic-sheet-tie', '2026-12-14T08:00:00.000Z'));
  assert.equal(await (await tab(fake, key)).openSheet('profile', profileQs).find(), 'synthetic-sheet-tie');
  assert.deepEqual(oldestFirst([{ id: 'b' }, { id: 'a', createdTime: 'x' }, { id: 'c', createdTime: '2026-01-01T00:00:00Z' }]).map(f => f.id), ['c', 'a', 'b'],
    'without a readable created time: after those with one, by id');
  // Nothing was trashed or rewritten.
  assert.equal(pointers(fake, PROFILE_FILE).length, 3);
  assert.ok(!fake.log.fetches.some(f => f.method === 'PATCH' || f.method === 'DELETE'));
  // The answers pointer and the keys are never resolved this way: two of them is still refused.
  const answers = [...fake.files].find(([, f]) => f.name === 'health-check-config.json')[1];
  fake.files.set('duplicate', { ...answers, createdTime: '2026-12-14T07:00:00.000Z' });
  await assert.rejects(tab(fake, key), { code: 'invalid_record' });
});

test('a pointer changed or gone between open and append, or before a delete, is refused: reload the page', async () => {
  const fake = fakeGoogle();
  const { key } = await createDataKey();
  const g = await tab(fake, key);
  const profile = g.openSheet('profile', profileQs);
  await profile.save(row(1));
  const id = await profile.find();
  fake.sheets.set('synthetic-sheet-other', [fake.sheets.get(id)[0]]);
  fake.titles.set('synthetic-sheet-other', 'Health check profile');
  const [pid, pointer] = pointers(fake, PROFILE_FILE)[0];
  const original = pointer.content;
  pointer.content = JSON.stringify({ ...JSON.parse(original), spreadsheetId: 'synthetic-sheet-other' });
  const changed = e => e.code === 'sheet_changed' && /reload the page/i.test(e.message);
  await assert.rejects(profile.save(row(2)), changed);
  await assert.rejects(profile.append([row(2), row(3)]), changed);
  await assert.rejects(profile.remove(['profile-1']), changed);
  assert.equal(fake.sheets.get(id).length, 2, 'nothing written or deleted');
  assert.equal(fake.sheets.get('synthetic-sheet-other').length, 1);
  // A handle opened now follows the new pointer.
  assert.equal(await g.openSheet('profile', profileQs).find(), 'synthetic-sheet-other');
  // A pointer gone: the open handle makes no second spreadsheet.
  pointer.content = original;
  fake.files.delete(pid);
  const made = fake.sheets.size;
  await assert.rejects(profile.save(row(2)), changed);
  assert.equal(fake.sheets.size, made);

  // The pains: an id read before the pointer changed is refused on append.
  const painId = await g.painSheetId(true);
  const [, painPointer] = pointers(fake, 'health-check-pains-config.json')[0];
  fake.sheets.set('synthetic-sheet-pains-2', [fake.sheets.get(painId)[0]]);
  fake.titles.set('synthetic-sheet-pains-2', 'Health check pains');
  painPointer.content = JSON.stringify({ version: 1, spreadsheetId: 'synthetic-sheet-pains-2' });
  await assert.rejects(g.appendPainRows(painId, [{ check_id: 'c1', saved_at: '2026-12-14T10:00:00.000Z', entry: 'x', area: 'x', level: 'x', kind: 'x' }]), changed);
  assert.equal(fake.sheets.get(painId).length, 1);
});

test('driveStore passes a changed sheet on as sheet_changed, with the same plain words', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const profile = drive.sheet('profile', profileQs);
  await profile.save(row(1));
  const [, pointer] = pointers(fake, PROFILE_FILE)[0];
  const id = JSON.parse(pointer.content).spreadsheetId;
  fake.sheets.set('synthetic-sheet-other', [fake.sheets.get(id)[0]]);
  fake.titles.set('synthetic-sheet-other', 'Health check profile');
  pointer.content = JSON.stringify({ ...JSON.parse(pointer.content), spreadsheetId: 'synthetic-sheet-other' });
  await assert.rejects(profile.append([row(2)]), e => e.code === 'sheet_changed' && /reload the page/i.test(e.message));
});

test('a pointer to a spreadsheet titled otherwise is refused, whether the title is the default or the site\'s', async () => {
  const fake = fakeGoogle();
  const { key } = await createDataKey();
  const g = await tab(fake, key);
  await g.openSheet('profile', profileQs).save(row(1));
  const id = await g.openSheet('profile', profileQs).find();
  fake.titles.set(id, 'Somebody else\'s sheet');
  const later = await tab(fake, key);
  await assert.rejects(later.openSheet('profile', profileQs).list(), e => e.code === 'wrong_sheet');
  await assert.rejects(later.openSheet('profile', profileQs).save(row(2)), e => e.code === 'wrong_sheet');
  assert.equal(fake.sheets.get(id).length, 2, 'nothing appended');
  // A title the site gives is checked too: the spreadsheet must carry the title it was made with.
  await assert.rejects(later.openSheet('profile', profileQs, { title: 'My knee profile (synthetic)' }).list(), e => e.code === 'wrong_sheet');
  fake.titles.set(id, 'Health check profile');
  assert.equal((await (await tab(fake, key)).openSheet('profile', profileQs).list()).length, 1);

  // The pains sheet is older than the title check (review HC56-1): renamed by the person, or under a site's changed
  // config.painTitle, it still opens when its header row is exactly the pains columns.
  await g.painSheetId(true);
  const painId = await g.painSheetId(false);
  fake.titles.set(painId, 'Renamed');
  assert.equal(await (await tab(fake, key)).painSheetId(false), painId);
  assert.equal(await (await tab(fake, key, { painTitle: 'Knee pains' })).painSheetId(false), painId);
  const renamed = await tab(fake, key);
  await renamed.appendPainRows(painId, [{ check_id: 'c1', saved_at: '2026-12-14T10:00:00.000Z', entry: 'x', area: 'x', level: 'x', kind: 'x' }]);
  assert.equal(fake.sheets.get(painId).length, 2, 'appended to the renamed pains sheet');
  // Titled otherwise and with another header: refused, nothing written.
  const header = fake.sheets.get(painId)[0];
  fake.sheets.get(painId)[0] = [...header.slice(0, -1), 'other'];
  await assert.rejects((await tab(fake, key)).painSheetId(false), e => e.code === 'wrong_sheet');
  fake.sheets.get(painId)[0] = header;
  // The right title still opens it whatever the header, as before (the header is checked on every read).
  fake.titles.set(painId, 'Knee pains');
  assert.equal(await (await tab(fake, key, { painTitle: 'Knee pains' })).painSheetId(false), painId);
  // A further sheet (new in v0.3) keeps the strict check: the right header alone is not enough.
  const profileId = await (await tab(fake, key)).openSheet('profile', profileQs).find();
  fake.titles.set(profileId, 'Renamed profile');
  await assert.rejects((await tab(fake, key)).openSheet('profile', profileQs).find(), e => e.code === 'wrong_sheet');
});

test('pains through pain-store and the rehearsal still pass the title check', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const g = new GoogleStore({ clientId: demo.driveClientId }, { questions, env: demo.driveEnv });
  await g.signIn();
  await g.grantDrive();
  await g.ensureSpreadsheet();
  g.useKey((await createDataKey()).key);
  await savePains(g, { checkId: 'check-1', savedAt: '2026-12-14T10:00:00.000Z', pains: [{ area: 'knee_left', level: 3, kind: 'pain' }], areaIds: ['knee_left'] });
  const again = new GoogleStore({ clientId: demo.driveClientId }, { questions, env: demo.driveEnv });
  await again.signIn();
  await again.grantDrive();
  again.useKey(g.key);
  assert.deepEqual(Object.keys(await listPains(again)), ['check-1']);
});

test('DemoStore names a further sheet\'s pointer with the site\'s prefix, as GoogleStore does', async () => {
  const demo = new DemoStore({ questions, storePrefix: 'knee-score' });
  await demo.signIn();
  await demo.grantDrive();
  demo.useKey((await createDataKey()).key);
  const profile = demo.openSheet('profile', profileQs);
  assert.equal(profile.file, 'knee-score.sheet.profile.json');
  await profile.save(row(1));
  assert.ok(demo.appData.has('knee-score.sheet.profile.json'));
  assert.ok(!demo.appData.has(PROFILE_FILE));
  const made = createStore({ storePrefix: 'knee-score' }, questions);
  assert.equal(made.mode, 'demo');
  await made.signIn();
  assert.equal(made.openSheet('profile', profileQs).file, 'knee-score.sheet.profile.json');
  assert.equal(new DemoStore({ questions }).storePrefix, 'health-check', 'the default is unchanged');
  assert.throws(() => new DemoStore({ questions, storePrefix: 'knee-data' }), e => e.code === 'configuration');
});

test('one row check: the store and driveStore.sheet accept and refuse the same rows', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const cases = [
    ['complete', row(1), true],
    ['an optional answer left empty', row(1, { knee: 'left', age: 41, note: '' }), true],
    ['an optional answer given', row(1, { knee: 'left', age: 41, note: 'brace' }), true],
    ['no label', { ...row(1), label: undefined }, false],
    ['a label too long', { ...row(1), label: 'x'.repeat(121) }, false],
    ['a required answer missing', row(1, { knee: 'left', note: null }), false],
    ['a required answer empty', row(1, { knee: 'left', age: null, note: null }), false],
    ['a key left out, even an optional one', row(1, { knee: 'left', age: 41 }), false],
    ['an answer out of range', row(1, { knee: 'left', age: 17, note: null }), false],
    ['an answer not an option', row(1, { knee: 'middle', age: 41, note: null }), false],
    ['an optional answer not an option', row(1, { knee: 'left', age: 41, note: 'cast' }), false],
    ['a question not in the sheet', row(1, { knee: 'left', age: 41, note: null, shoe: 9 }), false],
    ['a bad id', { ...row(1), id: 'bad id' }, false],
    ['a bad time', { ...row(1), savedAt: 'yesterday' }, false],
  ];
  for (const [what, item, ok] of cases) assert.equal(sheetRowOk(profileQs, item), ok, what);

  const fake = fakeGoogle();
  const g = await tab(fake, (await createDataKey()).key);
  const demo = new DemoStore({ questions });
  await demo.signIn(); await demo.grantDrive(); demo.useKey(g.key);
  const rehearsal = createRehearsal();
  const drive = createDriveStore({ clientId: rehearsal.driveClientId, questions, env: rehearsal.driveEnv });
  await drive.signIn(); await drive.grantDrive();
  const handles = [['GoogleStore', g.openSheet('profile', profileQs)], ['DemoStore', demo.openSheet('profile', profileQs)], ['driveStore', drive.sheet('profile', profileQs)]];
  let n = 0;
  for (const [what, item, ok] of cases) {
    for (const [who, h] of handles) {
      const fresh = { ...item, id: item.id === 'bad id' ? item.id : `row-${++n}` };
      const result = await h.save(fresh).then(() => true, e => { assert.equal(e.code, 'invalid_response', `${who}: ${what}: ${e.message}`); return false; });
      assert.equal(result, ok, `${who}: ${what}`);
    }
  }
});
