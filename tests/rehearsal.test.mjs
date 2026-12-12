import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { GoogleStore } from '../site/js/store.mjs';
import { createUserKey, unwrapUserKey, isEncrypted } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { reportText } from '../site/js/visit-model.mjs';
import { questions } from './helpers.mjs';

const driveStore = demo => createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });

test('Rehearsal: save, reopen, share only the preview and withdraw reader access', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const writer = driveStore(demo);
  await writer.signIn();
  assert.equal((await writer.grantDrive()).exists, false);
  const phrase = writer.generatePhrase();
  assert.equal((await writer.save(response, phrase)).created, true);
  await writer.signOut();

  const drive = driveStore(demo);
  await drive.signIn();
  assert.equal((await drive.grantDrive()).exists, true);
  assert.deepEqual(await drive.history(phrase), [response]);
  assert.equal((await drive.save(response, phrase)).created, false);

  const recipient = demo.recipient, text = reportText(questions, response, new Set(['sleep_hours']));
  const snapshot = await drive.shareSnapshot({ recipient, text });
  assert.equal(demo.readerCopy(snapshot.fileId), text);
  assert.ok(text.includes(questions.find(q => q.id === 'sleep_hours').text));
  assert.ok(!text.includes(questions.find(q => q.id === 'sleep_quality').text));
  assert.ok(!text.includes(phrase));
  assert.ok(!text.includes(response.label));
  await drive.revokeShare(snapshot);
  assert.equal(demo.readerCopy(snapshot.fileId), null);
  assert.deepEqual(await drive.history(phrase), [response]);
  await drive.signOut();
  assert.equal(external.mock.callCount(), 0);
});

test('Rehearsal: no existing data in a fresh page and no service access for other recipients', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected live request'); });
  const demo = createRehearsal(), drive = driveStore(demo);
  await drive.signIn();
  assert.equal((await drive.grantDrive()).exists, false);
  assert.deepEqual(await drive.history(''), []);
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response, drive.generatePhrase());
  const other = 'other@example.org';
  await assert.rejects(drive.shareSnapshot({ recipient: other, text: 'Synthetic trial' }), {
    code: 'share_failed', status: 403,
  });
  assert.equal(external.mock.callCount(), 0);
});

test('Rehearsal: the deployed check and the visit share one sheet, one wrapped key and mixed encryption history', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected live request'); });
  const demo = createRehearsal(), writes = [], rows = [];
  const localFetch = demo.driveEnv.fetch;
  demo.driveEnv.fetch = async (url, init) => {
    const result = await localFetch(url, init);
    if (result.ok && init.method === 'POST') {
      const path = new URL(url).pathname;
      writes.push(path);
      if (path.endsWith(':append')) rows.push(...JSON.parse(init.body).values);
    }
    return result;
  };
  const openCheck = async () => {
    const check = new GoogleStore({ clientId: demo.driveClientId }, { questions, env: demo.driveEnv });
    await check.signIn();
    await check.grantDrive();
    return check;
  };
  const [{ person, response: first }, { response: second }] = syntheticUsers(questions, 2, 2026);
  const check = await openCheck();
  const sheetId = check.sheetId;
  const { key, wrapped } = await createUserKey(person.passphrase, check.keyOwner);
  await check.saveKey(wrapped);
  check.useKey(key);
  await check.saveResponse(first);
  await check.signOut();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].slice(4).filter(isEncrypted).length, 4);
  const before = writes.length;

  const visit = driveStore(demo);
  await visit.signIn();
  assert.equal((await visit.grantDrive()).exists, true);
  await assert.rejects(visit.history('wrong test passphrase'), { code: 'unlock' });
  assert.deepEqual(await visit.history(person.passphrase), [first]);
  assert.equal(writes.length, before);
  assert.equal((await visit.save(second, person.passphrase)).created, true);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].slice(4).filter(isEncrypted).length, 18);
  assert.deepEqual(await visit.history(person.passphrase), [first, second]);
  await visit.signOut();

  const reopened = await openCheck();
  assert.equal(reopened.sheetId, sheetId);
  const savedKey = await reopened.loadKey();
  assert.deepEqual(savedKey, wrapped);
  reopened.useKey(await unwrapUserKey(savedKey, person.passphrase, reopened.keyOwner));
  const history = await reopened.listResponses();
  assert.deepEqual(history.map(r => r.answers), [first.answers, second.answers]);
  assert.ok(history.every(r => !r.locked.length));
  assert.deepEqual(writes.slice(before), ['/v4/spreadsheets/' + sheetId + '/values/data!A1:append']);
  assert.equal(network.mock.callCount(), 0);
});
