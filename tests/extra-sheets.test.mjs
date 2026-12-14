// One sign-in, several sheets (B13): store.openSheet(name, questions) and driveStore.sheet(name, questions), against the
// in-memory stand-in for Google (helpers.mjs fakeGoogle) and the rehearsal. Fictional data only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle } from './helpers.mjs';
import { GoogleStore, DemoStore, SIGN_IN_SCOPES, FIXED_COLUMNS, storeFiles, sheetFile, checkSheetName, RESERVED_SHEET_NAMES } from '../site/api/latest/store.mjs';
import { createDataKey, isEncrypted } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { config } from '../site/api/latest/config.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

// A fictional profile: which knee, an age, a sex.
const profileQs = [
  { id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] },
  { id: 'age', type: 'number', min: 18, max: 120, step: 1 },
  { id: 'sex', type: 'choice', options: [{ value: 'female' }, { value: 'male' }, { value: 'other' }] },
];
const row = (n, answers = { knee: 'left', age: 40 + n, sex: 'other' }) =>
  ({ id: `profile-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Test Person 01 (synthetic)', answers });
const invalid = e => e.code === 'invalid_record';
const PROFILE_FILE = 'health-check.sheet.profile.json';

async function signedIn(fake = fakeGoogle(), extra = {}) {
  const g = new GoogleStore({ clientId: config.clientId, ...extra }, { questions, env: fake.env });
  await g.signIn();
  await g.grantDrive();
  const { key } = await createDataKey();
  g.useKey(key);
  return { fake, g, key };
}

test('a further sheet is made on its first save, with its pointer in app data, under the one sign-in and its five scopes', async () => {
  const { fake, g } = await signedIn();
  const profile = g.openSheet('profile', profileQs);
  assert.equal(profile.file, PROFILE_FILE);
  assert.equal(profile.title, 'Health check profile');
  assert.equal(await profile.find(), null, 'nothing is made before a save');
  assert.equal(fake.titles.size, 1, 'only the answers spreadsheet so far');

  await profile.save(row(1));
  const id = await profile.find();
  assert.match(id, /^synthetic-sheet-/);
  assert.notEqual(id, g.sheetId);
  assert.equal(fake.titles.get(id), 'Health check profile');
  const pointer = [...fake.files.values()].find(f => f.name === PROFILE_FILE);
  assert.deepEqual(pointer.parents, ['appDataFolder']);
  assert.deepEqual({ ...JSON.parse(pointer.content), g17: undefined }, { version: 1, spreadsheetId: id, sheet: 'profile', g17: undefined });

  // Columns: G17's _row, the fixed columns, the sheet's own question ids. Every answer is an enc2 cell.
  const [header, stored] = fake.sheets.get(id);
  assert.deepEqual(header, ['_row', ...FIXED_COLUMNS, 'knee', 'age', 'sex']);
  assert.equal(stored[1], 'profile-1');
  for (const cell of stored.slice(4)) assert.ok(isEncrypted(cell), 'every answer encrypted');
  for (const clear of ['left', '41', 41, 'other']) assert.ok(!stored.includes(clear), 'no clear answer in any cell');
  assert.deepEqual(await profile.list(), [{ ...row(1), locked: [] }]);

  // No second consent, no new scope: one token request, for exactly the five.
  assert.equal(fake.log.tokenRequests.length, 1);
  assert.equal(fake.log.tokenRequests[0].scope, SIGN_IN_SCOPES.join(' '));
  assert.deepEqual([...SIGN_IN_SCOPES], ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.appdata', 'https://www.googleapis.com/auth/drive.file']);
  assert.deepEqual(fake.log.revoked, []);
  // The answers sheet is untouched.
  assert.equal(fake.sheets.get(g.sheetId).length, 1, 'only its header');
});

test('a further sheet reopens by its recorded id, in a later session, and a second save makes no second spreadsheet', async () => {
  const { fake, g, key } = await signedIn();
  await g.openSheet('profile', profileQs).save(row(1));
  const id = await g.openSheet('profile', profileQs).find();

  const again = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  await again.signIn();
  await again.grantDrive();
  again.useKey(key);
  const profile = again.openSheet('profile', profileQs);
  assert.equal(await profile.find(), id);
  await profile.save(row(2));
  assert.equal(fake.titles.size, 2, 'the answers and one profile');
  assert.deepEqual((await profile.list()).map(r => r.id), ['profile-1', 'profile-2']);

  // Without the key, the rows list as locked; another key does not open them.
  again.useKey(null);
  assert.deepEqual((await profile.list()).map(r => r.locked), [['knee', 'age', 'sex'], ['knee', 'age', 'sex']]);
  again.useKey((await createDataKey()).key);
  await assert.rejects(profile.list(), e => e.code === 'cell_open_failed');
  again.useKey(null);
  await assert.rejects(profile.save(row(3)), e => e.code === 'key_needed');
});

test('two sheets and two sites keep apart: each its own spreadsheet and pointer', async () => {
  const { fake, g } = await signedIn();
  await g.openSheet('profile', profileQs).save(row(1));
  await g.openSheet('goals', [{ id: 'goal', type: 'choice', options: [{ value: 'walk' }, { value: 'run' }] }]).save({ id: 'goal-1', savedAt: '2026-12-14T11:00:00.000Z', label: 'Synthetic test visit', answers: { goal: 'walk' } });
  const knee = new GoogleStore({ clientId: config.clientId, storePrefix: 'knee-score', productName: 'Knee score' }, { questions, env: fake.env });
  await knee.signIn(); await knee.grantDrive();
  knee.useKey((await createDataKey()).key);
  const kp = knee.openSheet('profile', profileQs);
  assert.equal(kp.file, 'knee-score.sheet.profile.json');
  assert.equal(await kp.find(), null, 'another site does not see this site\'s profile');
  await kp.save(row(5));
  const names = [...fake.files.values()].map(f => f.name);
  for (const n of [PROFILE_FILE, 'health-check.sheet.goals.json', 'knee-score.sheet.profile.json']) assert.equal(names.filter(x => x === n).length, 1, n);
  assert.ok([...fake.titles.values()].includes('Knee score profile'));
});

test('a further sheet with a changed header, or a pointer naming another sheet, is refused', async () => {
  const { fake, g } = await signedIn();
  const profile = g.openSheet('profile', profileQs);
  await profile.save(row(1));
  const id = await profile.find();
  const header = fake.sheets.get(id)[0];
  fake.sheets.get(id)[0] = [...header.slice(0, -2), 'sex', 'age'];
  await assert.rejects(profile.list(), invalid, 'columns out of order');
  await assert.rejects(profile.save(row(2)), invalid, 'append checks the header too');
  fake.sheets.get(id)[0] = header;
  // Different questions for the same name: a schema change, refused.
  await assert.rejects(g.openSheet('profile', profileQs.slice(0, 2)).list(), invalid);
  // A clear cell where an answer should be sealed: the row is left out and named, never trusted (review HC58-1).
  const saved = fake.sheets.get(id)[1];
  const cell = saved[4];
  for (const odd of ['left', '']) {
    saved[4] = odd;
    const got = await profile.list();
    assert.equal(got.length, 0);
    assert.deepEqual(got.skipped, ['profile-1']);
  }
  saved[4] = cell;
  assert.equal((await profile.list()).length, 1);
  // The pointer must name this sheet.
  const pointer = [...fake.files.values()].find(f => f.name === PROFILE_FILE);
  pointer.content = JSON.stringify({ ...JSON.parse(pointer.content), sheet: 'goals' });
  await assert.rejects(profile.find(), invalid);
});

test('sheet names, questions and titles are checked; the file names never collide (review M1 kept)', async () => {
  for (const bad of ['', 'Profile', '1x', 'a_b', 'a--b', 'a-', '-a', 'x'.repeat(33), 'a.b', '../x', 'a b', null, 7, ...RESERVED_SHEET_NAMES]) {
    assert.throws(() => checkSheetName(bad), e => e.code === 'configuration', String(bad));
    assert.throws(() => sheetFile(bad), e => e.code === 'configuration', String(bad));
  }
  for (const ok of ['profile', 'p', 'knee-history', 'a1-b2', 'x'.repeat(32)]) assert.equal(checkSheetName(ok), ok);
  assert.throws(() => sheetFile('profile', 'knee-data'), e => e.code === 'configuration', 'the prefix rule still holds');

  // Every app data name of every prefix and sheet name below is distinct.
  const prefixes = ['health-check', 'health', 'knee-score', 'a', 'a-b', 'a-sheet', 'a-sheet-profile', 'profile', 'sheet', 'key', 'config', 'health-check-config'];
  const names = ['profile', 'a', 'b', 'a-b', 'b-profile', 'sheet-profile', 'key-x', 'config-x', 'profile-config'];
  const owner = new Map();
  for (const p of prefixes) {
    for (const f of [...Object.values(storeFiles(p)), ...names.map(n => sheetFile(n, p))]) {
      assert.ok(!owner.has(f), `${f}: ${owner.get(f)} and ${p}`);
      owner.set(f, p);
    }
  }

  const { g } = await signedIn();
  for (const qs of [[], 'x', [{ id: 'a b', type: 'text' }], [{ id: 'a', type: 'text' }, { id: 'a', type: 'text' }], [{ id: 'response_id', type: 'text' }], [{ id: '_row', type: 'text' }], [{ id: 'a' }]]) {
    assert.throws(() => g.openSheet('profile', qs), e => e.code === 'configuration', JSON.stringify(qs));
  }
  assert.throws(() => g.openSheet('profile', profileQs, { title: '' }), e => e.code === 'configuration');
  assert.equal(g.openSheet('profile', profileQs, { title: 'My knee profile (synthetic)' }).title, 'My knee profile (synthetic)');
  // A row answers this sheet's questions only.
  await assert.rejects(g.openSheet('profile', profileQs).save({ ...row(1), answers: { knee: 'left', shoe: 9 } }), e => e.code === 'invalid_response');
  await assert.rejects(g.openSheet('profile', profileQs).save({ ...row(1), id: 'bad id' }), e => e.code === 'invalid_response');
});

test('a further sheet needs a sign-in, and Drive, before it opens', async () => {
  const fake = fakeGoogle();
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  assert.throws(() => g.openSheet('profile', profileQs), e => e.code === 'not_signed_in');
  const unset = new GoogleStore({ clientId: '' }, { questions, env: fake.env });
  assert.throws(() => unset.openSheet('profile', profileQs), e => e.code === 'not_configured');
  await g.signIn();
  const profile = g.openSheet('profile', profileQs);
  await g.signOut();
  await assert.rejects(profile.save(row(1)), e => e.code === 'not_signed_in');
  assert.throws(() => new DemoStore({ questions }).openSheet('profile', profileQs), e => e.code === 'not_signed_in');
});

test('DemoStore: the same contract, file name, columns and encrypted cells, in memory', async () => {
  const demo = new DemoStore({ questions });
  await demo.signIn();
  const profile = demo.openSheet('profile', profileQs);
  assert.equal(profile.file, PROFILE_FILE);
  await assert.rejects(profile.save(row(1)), e => e.code === 'drive_not_granted');
  await demo.grantDrive();
  assert.equal(await profile.find(), null);
  assert.deepEqual(await profile.list(), []);
  await assert.rejects(profile.save(row(1)), e => e.code === 'key_needed');
  const { key } = await createDataKey();
  demo.useKey(key);
  await profile.save(row(1));
  await profile.save(row(2, { knee: 'right', age: 33, sex: 'female' }));
  const t = demo.extraSheets.get('profile');
  assert.deepEqual(t.values[0], [...FIXED_COLUMNS, 'knee', 'age', 'sex'], 'Google\'s header without G17\'s _row');
  for (const r of t.values.slice(1)) for (const cell of r.slice(3)) assert.ok(isEncrypted(cell));
  assert.deepEqual(JSON.parse(demo.appData.get(PROFILE_FILE)), { version: 1, spreadsheetId: 'demo-profile', sheet: 'profile' });
  assert.deepEqual((await profile.list()).map(r => r.answers), [row(1).answers, { knee: 'right', age: 33, sex: 'female' }]);
  assert.equal(await profile.remove(['profile-1']), 1);
  assert.deepEqual((await profile.list()).map(r => r.id), ['profile-2']);
  await assert.rejects(profile.remove(['profile-1']), invalid);
  await assert.rejects(demo.openSheet('profile', profileQs.slice(1)).list(), invalid, 'a changed header');
  for (const bad of ['pains', 'Profile']) assert.throws(() => demo.openSheet(bad, profileQs), e => e.code === 'configuration');
  assert.equal(demo.openSheet.length, GoogleStore.prototype.openSheet.length);
});

test('driveStore.sheet: only after sign-in; a profile saved before any check, read back, kept apart from the answers, deleted', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const drive = createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });
  assert.throws(() => drive.sheet('profile', profileQs), e => e.code === 'sign_in');
  await drive.signIn();
  assert.throws(() => drive.sheet('pains', profileQs), e => e.code === 'configuration');
  assert.throws(() => drive.sheet('profile', []), e => e.code === 'configuration');
  await drive.grantDrive();
  const profile = drive.sheet('profile', profileQs);
  assert.equal(profile.name, 'profile');
  assert.deepEqual(await profile.list(), [], 'nothing yet, and no key made by a read');

  // The first save makes the data key, the answers spreadsheet and the profile spreadsheet.
  assert.deepEqual(await profile.save(row(1)), { created: true });
  assert.deepEqual(await profile.save(row(1)), { created: false }, 'the same row again writes nothing');
  await assert.rejects(profile.save(row(1, { knee: 'right', age: 41, sex: 'other' })), e => e.code === 'conflict');
  await assert.rejects(profile.save({ ...row(2), label: 'Real person' }), e => e.code === 'invalid_response', 'the label rule applies');
  await assert.rejects(profile.save({ ...row(2), answers: { knee: 'left', age: 17, sex: 'other' } }), e => e.code === 'invalid_response');
  await profile.save(row(2));
  assert.deepEqual(await profile.list(), [row(1), row(2)]);

  // The answers keep their own sheet; a check saved after uses the same data key.
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response);
  assert.deepEqual((await drive.history()).map(r => r.id), [response.id]);
  assert.deepEqual((await profile.list()).map(r => r.id), ['profile-1', 'profile-2']);

  await assert.rejects(profile.remove(['profile-9']), e => e.code === 'unknown_row');
  const out = await profile.remove(['profile-1']);
  assert.equal(out.removed, 1);
  assert.deepEqual(out.rows, [row(2)]);
  assert.deepEqual((await drive.history()).map(r => r.id), [response.id], 'the answers are untouched');

  // A handle belongs to its sign-in.
  await drive.signOut();
  await assert.rejects(profile.list(), e => e.code === 'sign_in');
  await drive.signIn();
  await drive.grantDrive();
  assert.deepEqual(await drive.sheet('profile', profileQs).list(), [row(2)], 'reopened by its recorded id');
});

test('driveStore.sheet on the stand-in for Google: one consent for the five scopes, every cell encrypted', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  await drive.sheet('profile', profileQs).save(row(1));
  assert.deepEqual(fake.log.tokenRequests.map(r => r.scope), [SIGN_IN_SCOPES.join(' ')]);
  const id = [...fake.titles].find(([, title]) => title === 'Health check profile')[0];
  for (const cell of fake.sheets.get(id)[1].slice(4)) assert.ok(isEncrypted(cell));
  const hosts = new Set(fake.log.fetches.map(f => new URL(f.url).hostname));
  assert.deepEqual([...hosts].sort(), ['sheets.googleapis.com', 'www.googleapis.com']);
});
