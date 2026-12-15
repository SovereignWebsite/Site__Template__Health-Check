import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { headerRow, PAIN_COLUMNS, PAIN_CONFIG_FILE } from '../site/api/latest/store.mjs';
import { isEncrypted, createDataKey, importDataKey } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { cleanPains, toPainRows, fromPainRows, PAIR_IDS } from '../site/api/latest/pain-store.mjs';
import { scores } from '../site/api/latest/body-score.mjs';
import { questions, readJSON } from './helpers.mjs';

const areaIds = readJSON('site/api/latest/data/body-map.json').areas.map(a => a.id);
const [{ response }, { response: other }] = syntheticUsers(questions, 2, 2026);

// Record every write the rehearsal's simulated Google receives, by spreadsheet.
function watched() {
  const demo = createRehearsal(), appends = [], creates = [], appData = [];
  const real = demo.driveEnv.fetch;
  demo.driveEnv.fetch = async (url, init = {}) => {
    const res = await real(url, init);
    const u = new URL(url);
    if (res.ok && init.method === 'POST') {
      if (u.pathname === '/v4/spreadsheets') creates.push(JSON.parse(init.body).properties.title);
      else if (u.pathname.endsWith(':append')) appends.push({ sheet: u.pathname.split('/')[3], values: JSON.parse(init.body).values });
      else if (u.pathname.startsWith('/upload')) appData.push(init.body.match(/"name":"([^"]+)"/)?.[1]);
    }
    return res;
  };
  const drive = createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });
  return { demo, drive, appends, creates, appData };
}

test('Pains: saved to their own spreadsheet, encrypted, read back; the answers sheet keeps its columns', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const { drive, appends, creates, appData } = watched();
  await drive.signIn();
  await drive.grantDrive();
  await drive.save(response);
  const pains = [{ area: 'right_knee', level: 7, kind: 'pain' }, { area: 'lower_back', level: 4, kind: 'stiff' }];
  const saved = await drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains, areaIds });
  assert.equal(saved.created, 2);
  assert.deepEqual(saved.pains, pains);
  assert.deepEqual(creates, ['Health check responses', 'Health check pains']);
  assert.ok(appData.includes(PAIN_CONFIG_FILE));

  const answers = appends.filter(a => a.sheet === 'rehearsalSheet');
  assert.deepEqual(answers[0].values[0], ['_row', ...headerRow(questions)], 'the answers header is unchanged');
  assert.equal(answers.length, 2, 'header and one check: nothing else written to the answers sheet');
  assert.equal(answers[1].values[0].length, 1 + headerRow(questions).length);

  const painWrites = appends.filter(a => a.sheet === 'rehearsalPainSheet');
  assert.deepEqual(painWrites[0].values[0], ['_row', ...PAIN_COLUMNS]);
  const rows = painWrites[1].values;
  assert.equal(rows.length, 2);
  for (const [i, row] of rows.entries()) {
    const [, checkId, savedAt, entry, area, level, kind] = row;
    assert.equal(checkId, response.id);
    assert.equal(savedAt, response.savedAt);
    assert.equal(entry, String(i));
    for (const cell of [area, level, kind]) assert.ok(isEncrypted(cell), 'area, level and kind are encrypted');
    assert.ok(!JSON.stringify(row).includes('knee'));
  }

  // Read back now, and again after history.
  assert.deepEqual(await drive.pains(), { [response.id]: pains });
  await drive.history();
  assert.deepEqual(await drive.pains(), { [response.id]: pains });

  // The same entries again write nothing; different entries for the same check are refused.
  const before = appends.length;
  assert.equal((await drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains, areaIds })).created, 0);
  assert.equal(appends.length, before);
  await assert.rejects(drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [pains[0]], areaIds }), e => e.code === 'conflict');

  // A second check adds its own rows to the same pains spreadsheet.
  await drive.save(other);
  await drive.savePains({ checkId: other.id, savedAt: other.savedAt, pains: [{ area: 'heart', level: 2, kind: 'weak' }], areaIds });
  assert.deepEqual(Object.keys(await drive.pains()).sort(), [response.id, other.id].sort());
  assert.equal(creates.length, 2, 'no third spreadsheet');
});

test('Pains: none entered writes nothing, and invalid entries are refused before any write', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const { drive, creates } = watched();
  await drive.signIn();
  await drive.grantDrive();
  await drive.save(response);
  assert.equal((await drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [], areaIds })).created, 0);
  assert.deepEqual(creates, ['Health check responses']);
  // An old pair id is readable but never written: a new entry names its side.
  for (const bad of [{ area: 'tail', level: 3, kind: 'pain' }, { area: 'right_knee', level: 11, kind: 'pain' },
    { area: 'right_knee', level: 2.5, kind: 'pain' }, { area: 'right_knee', level: 3, kind: 'itch' }, { area: 'knees', level: 3, kind: 'pain' }]) {
    await assert.rejects(drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [bad], areaIds }), e => e.code === 'invalid_pain');
  }
  assert.deepEqual(creates, ['Health check responses']);
  // One per area (v0.9): the higher of two ratings of one kind, in either order (review HC76-2: as latest() keeps); the
  // kind written is the band of the level (5: stiffness).
  for (const two of [[3, 5], [5, 3]]) {
    assert.deepEqual(cleanPains(two.map(level => ({ area: 'right_knee', level, kind: 'pain' })), areaIds),
      [{ area: 'right_knee', level: 5, kind: 'stiff' }]);
  }
  assert.deepEqual(cleanPains([{ area: 'right_knee', level: 3, kind: 'pain' }, { area: 'left_knee', level: 0, kind: 'pain' }], areaIds).length, 2);
});

test('Pains: a cell moved to another row, column or file does not open', async () => {
  const key = await importDataKey((await createDataKey()).record);
  const rows = await toPainRows(key, 'sheetA', 'check1', '2026-12-13T10:00:00.000Z',
    [{ area: 'right_knee', level: 7, kind: 'pain' }, { area: 'neck', level: 2, kind: 'weak' }]);
  assert.deepEqual(await fromPainRows(key, 'sheetA', rows), { check1: [{ area: 'right_knee', level: 7, kind: 'pain' }, { area: 'neck', level: 2, kind: 'weak' }] });
  await assert.rejects(fromPainRows(key, 'sheetB', rows));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], area: rows[1].area }]));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], level: rows[0].area }]));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], area: 'knees' }]));
  // N1: a value that decrypts but is not a valid entry fails closed.
  const bad = await toPainRows(key, 'sheetA', 'check2', '2026-12-13T10:00:00.000Z', [{ area: 'right_knee', level: 7, kind: 'pain' }]);
  assert.deepEqual(await fromPainRows(key, 'sheetA', bad, ['right_knee']), { check2: [{ area: 'right_knee', level: 7, kind: 'pain' }] });
  await assert.rejects(fromPainRows(key, 'sheetA', bad, ['neck']));
  for (const v of [{ area: 'knees', level: 11, kind: 'pain' }, { area: 'knees', level: 2.5, kind: 'pain' }, { area: 'knees', level: 3, kind: 'sore' }, { area: 'Knees!', level: 3, kind: 'pain' }]) {
    await assert.rejects(fromPainRows(key, 'sheetA', await toPainRows(key, 'sheetA', 'check3', '2026-12-13T10:00:00.000Z', [v])));
  }
});

test('Left and right (B5): an entry saved under the old "knees" id still reads, and colours both knees', async t => {
  const key = await importDataKey((await createDataKey()).record);
  const map = readJSON('site/api/latest/data/body-map.json');
  // Written as a build before the split wrote it.
  const rows = await toPainRows(key, 'sheetA', 'check1', '2026-12-12T10:00:00.000Z', [{ area: 'knees', level: 7, kind: 'pain' }]);
  for (const ids of [undefined, areaIds]) {
    assert.deepEqual(await fromPainRows(key, 'sheetA', rows, ids), { check1: [{ area: 'knees', level: 7, kind: 'pain' }] });
  }
  for (const old of PAIR_IDS) assert.ok(map.aliases[old], old);
  // An id that is neither an area nor an old pair id still fails closed.
  const unknown = await toPainRows(key, 'sheetA', 'c9', '2026-12-12T10:00:00.000Z', [{ area: 'kneecaps', level: 1, kind: 'pain' }]);
  await assert.rejects(fromPainRows(key, 'sheetA', unknown, areaIds));
  assert.deepEqual(scores({}, questions, map, (await fromPainRows(key, 'sheetA', rows, areaIds)).check1), { left_knee: 0.7, right_knee: 0.7 });

  // Through the store: a sheet holding an older "knees" entry still lists, and a later check saves beside it.
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const { drive } = watched();
  await drive.signIn();
  await drive.grantDrive();
  await drive.save(response);
  await drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [{ area: 'knees', level: 8, kind: 'pain' }], areaIds: ['knees'] });
  await drive.save(other);
  const now = [{ area: 'right_knee', level: 7, kind: 'pain' }];
  assert.deepEqual((await drive.savePains({ checkId: other.id, savedAt: other.savedAt, pains: now, areaIds })).pains, now);
  const listed = await drive.pains();
  assert.deepEqual(listed[response.id], [{ area: 'knees', level: 8, kind: 'pain' }]);
  assert.deepEqual(listed[other.id], now);
  assert.deepEqual(scores({}, questions, map, listed[other.id]), { right_knee: 0.7 }, 'the new entry colours the right knee only');
});
