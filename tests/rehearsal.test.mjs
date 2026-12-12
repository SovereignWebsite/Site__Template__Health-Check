import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { createMailStore } from '../site/js/mail-store.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { reportText, messageFor, validateDraft } from '../site/js/visit-model.mjs';
import { questions } from './helpers.mjs';

const driveStore = demo => createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });
const mailStore = demo => createMailStore({ clientId: demo.mailClientId, env: demo.mailEnv });

test('Rehearsal: save, reopen, share a preview, exchange test messages and withdraw reader access', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const writer = driveStore(demo);
  const account = await writer.signIn();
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
  const mail = mailStore(demo);
  assert.equal((await mail.signIn()).email, account.email);
  await mail.authoriseRead();
  assert.deepEqual(await mail.inbox(), []);

  await mail.authoriseSend();
  const draft = messageFor('report', recipient, { ...snapshot, recipient });
  validateDraft(draft);
  assert.ok(draft.body.includes(snapshot.webViewLink));
  assert.ok(!draft.body.includes(text));
  const sent = await mail.send(draft);
  await mail.authoriseRead();
  const listed = await mail.inbox(recipient);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].threadId, sent.threadId);
  const note = await mail.read(listed[0].id);
  assert.equal(note.from, recipient);
  assert.match(note.body, /Simulated reply/);
  assert.ok(!note.body.includes(phrase));
  await mail.authoriseSend();
  const followup = messageFor('reply', recipient, null, note);
  validateDraft(followup);
  const reply = await mail.send(followup);
  assert.equal(reply.threadId, sent.threadId);
  await drive.revokeShare(snapshot);
  assert.equal(demo.readerCopy(snapshot.fileId), null);
  assert.deepEqual(await drive.history(phrase), [response]);
  await mail.signOut();
  await drive.signOut();
  assert.equal(external.mock.callCount(), 0);
});

test('Rehearsal: no existing data in a fresh page and no service access for other recipients', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected live request'); });
  const demo = createRehearsal(), drive = driveStore(demo), mail = mailStore(demo);
  await drive.signIn();
  assert.equal((await drive.grantDrive()).exists, false);
  assert.deepEqual(await drive.history(''), []);
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response, drive.generatePhrase());
  const other = 'other@example.org';
  await assert.rejects(drive.shareSnapshot({ recipient: other, text: 'Synthetic trial' }), {
    code: 'share_failed', status: 403,
  });
  await mail.signIn();
  await mail.authoriseSend();
  await assert.rejects(mail.send({ to: other, subject: '[Health Check test] Wrong recipient', body: 'Fictional' }), {
    code: 'google', status: 403,
  });
  await mail.authoriseRead();
  assert.deepEqual(await mail.inbox(), []);
  assert.equal(external.mock.callCount(), 0);
});
