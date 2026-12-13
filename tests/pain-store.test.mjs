import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { headerRow, PAIN_COLUMNS, PAIN_CONFIG_FILE } from '../site/js/store.mjs';
import { isEncrypted, createDataKey, importDataKey } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { cleanPains, toPainRows, fromPainRows } from '../site/js/pain-store.mjs';
import { questions, readJSON } from './helpers.mjs';

const areaIds = readJSON('site/data/body-map.json').areas.map(a => a.id);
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
  const pains = [{ area: 'knees', level: 7, kind: 'pain' }, { area: 'lower_back', level: 4, kind: 'stiff' }];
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
    assert.ok(!JSON.stringify(row).includes('knees'));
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
  for (const bad of [{ area: 'tail', level: 3, kind: 'pain' }, { area: 'knees', level: 11, kind: 'pain' },
    { area: 'knees', level: 2.5, kind: 'pain' }, { area: 'knees', level: 3, kind: 'itch' }]) {
    await assert.rejects(drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [bad], areaIds }), e => e.code === 'invalid_pain');
  }
  assert.deepEqual(creates, ['Health check responses']);
  assert.deepEqual(cleanPains([{ area: 'knees', level: 3, kind: 'pain' }, { area: 'knees', level: 5, kind: 'pain' }], areaIds),
    [{ area: 'knees', level: 3, kind: 'pain' }]);
});

test('Pains: a cell moved to another row, column or file does not open', async () => {
  const key = await importDataKey((await createDataKey()).record);
  const rows = await toPainRows(key, 'sheetA', 'check1', '2026-12-13T10:00:00.000Z',
    [{ area: 'knees', level: 7, kind: 'pain' }, { area: 'neck', level: 2, kind: 'weak' }]);
  assert.deepEqual(await fromPainRows(key, 'sheetA', rows), { check1: [{ area: 'knees', level: 7, kind: 'pain' }, { area: 'neck', level: 2, kind: 'weak' }] });
  await assert.rejects(fromPainRows(key, 'sheetB', rows));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], area: rows[1].area }]));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], level: rows[0].area }]));
  await assert.rejects(fromPainRows(key, 'sheetA', [{ ...rows[0], area: 'knees' }]));
  // N1: a value that decrypts but is not a valid entry fails closed.
  const bad = await toPainRows(key, 'sheetA', 'check2', '2026-12-13T10:00:00.000Z', [{ area: 'knees', level: 7, kind: 'pain' }]);
  assert.deepEqual(await fromPainRows(key, 'sheetA', bad, ['knees']), { check2: [{ area: 'knees', level: 7, kind: 'pain' }] });
  await assert.rejects(fromPainRows(key, 'sheetA', bad, ['neck']));
  for (const v of [{ area: 'knees', level: 11, kind: 'pain' }, { area: 'knees', level: 2.5, kind: 'pain' }, { area: 'knees', level: 3, kind: 'sore' }, { area: 'Knees!', level: 3, kind: 'pain' }]) {
    await assert.rejects(fromPainRows(key, 'sheetA', await toPainRows(key, 'sheetA', 'check3', '2026-12-13T10:00:00.000Z', [v])));
  }
});
