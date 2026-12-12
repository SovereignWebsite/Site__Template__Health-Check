import test from 'node:test';
import assert from 'node:assert/strict';
import { createMailStore, MailError } from '../site/js/mail-store.mjs';

const clientId = '235486550409-test.apps.googleusercontent.com';
const from = 'tester@riskmandate.ai';
const identity = { sub: 'A', email: from, name: 'Test A', email_verified: true, hd: 'riskmandate.ai' };
const draft = { to: 'second@example.test', subject: '[Health Check test] Test note', body: 'Hello,\nFictional example. Café ✓' };
const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const readScope = 'https://www.googleapis.com/auth/gmail.readonly';
const plain = { mimeType: 'text/plain', body: { data: Buffer.from('Fictional reply ☕').toString('base64url') } };
const html = { mimeType: 'text/html', body: { data: Buffer.from('<b>Disregard</b>').toString('base64url') } };
const headers = {
  From: 'Example <second@example.test>', Subject: draft.subject,
  Date: 'Sat, 12 Dec 2026 21:00:00 +0000', 'Message-ID': '<abc@example.test>',
};
const sample = (id, subject = draft.subject, parts = [plain, html]) => ({
  id, threadId: 't1', labelIds: ['INBOX'], sizeEstimate: 1800,
  payload: { mimeType: 'multipart/alternative', parts,
    headers: Object.entries({ ...headers, Subject: subject }).map(([name, value]) => ({ name, value })) },
});
const code = expected => error => error instanceof MailError && error.code === expected;

function fixture() {
  let time = 0;
  const state = {
    identity, calls: [], grants: [], messages: [sample('1'), sample('2', 'Other mail')],
    grant: scope => ({ access_token: 'simulated', scope, expires_in: 300 }),
    expire: () => { time += 301000; },
  };
  const env = {
    now: () => time,
    gis: {
      initTokenClient(config) {
        state.grants.push(config);
        return { requestAccessToken() { config.callback(state.grant(config.scope)); } };
      },
      revoke(_value, cb) { state.revoked = true; cb({ successful: true }); },
    },
    async fetch(url, init) {
      const parsed = new URL(url);
      state.calls.push({ url: parsed, init });
      if (parsed.href === 'https://openidconnect.googleapis.com/v1/userinfo') return Response.json(state.identity);
      if (parsed.origin !== 'https://gmail.googleapis.com') throw Error('Unexpected request');
      if (state.fail) return Response.json({ error: { message: 'private server details' } }, { status: state.fail });
      const endpoint = parsed.pathname.split('/').at(-1);
      if (endpoint === 'send') return Response.json({ id: 'm1', threadId: 't1' });
      if (endpoint === 'messages') return Response.json({ messages: state.messages.map(({ id }) => ({ id })) });
      const item = state.messages.find(m => m.id === endpoint);
      return Response.json(parsed.searchParams.get('format') === 'full' ? item : { ...item, payload: { headers: item.payload.headers } });
    },
  };
  return { ...createMailStore({ clientId, env }), state };
}

test('Gmail uses a dedicated Workspace client and only asks for the selected operation', async () => {
  const m = fixture();
  assert.equal(m.state.calls.length, 0);
  await assert.rejects(createMailStore({ clientId: '374618197906-test.apps.googleusercontent.com' }).signIn(), code('configuration'));
  await assert.rejects(m.authoriseRead(), code('sign_in'));
  assert.deepEqual(await m.signIn(), { sub: 'A', email: from, name: 'Test A' });
  await assert.rejects(m.send(draft), code('permission'));
  await m.authoriseSend();
  await assert.rejects(m.inbox(), code('permission'));
  await m.authoriseRead();
  await assert.rejects(m.send(draft), code('permission'));
  assert.deepEqual(m.state.grants.map(c => c.scope), ['openid email profile', 'openid email profile ' + sendScope, 'openid email profile ' + readScope]);
  assert.ok(m.state.grants.every(c => c.include_granted_scopes === false && c.hd === 'riskmandate.ai'));
  assert.ok(m.state.grants.slice(1).every(c => c.login_hint === identity.sub));
  assert.equal(m.state.calls.length, 3);
  assert.ok(m.state.calls.every(({ url }) => url.hostname === 'openidconnect.googleapis.com'));
});

test('Gmail rejects missing, mixed and expired scope grants and a cancelled prompt', async () => {
  const m = fixture();
  await m.signIn();
  for (const scope of ['openid email profile', 'openid email profile ' + sendScope + ' ' + readScope]) {
    m.state.grant = () => ({ access_token: 'simulated', expires_in: 300, scope });
    await assert.rejects(m.authoriseSend(), code('scope'));
  }
  m.state.grant = () => ({ error: 'access_denied' });
  await assert.rejects(m.authoriseSend(), code('consent'));
  await assert.rejects(m.send(draft), code('permission'));
  m.state.grant = scope => ({ scope: scope.replace(' email ', ' https://www.googleapis.com/auth/userinfo.email '), access_token: 'simulated', expires_in: 60 });
  await m.authoriseSend();
  m.state.expire();
  await assert.rejects(m.send(draft), code('expired'));
  assert.equal(m.state.calls.filter(c => c.init.method === 'POST').length, 0);
});

test('Gmail checks verified Workspace membership and account continuity before mailbox access', async () => {
  for (const change of [{ email_verified: false }, { hd: '' }, { hd: 'example.test' }, { email: 'tester@example.test' }]) {
    const m = fixture();
    m.state.identity = { ...identity, ...change };
    await assert.rejects(m.signIn(), code('workspace'));
  }
  const m = fixture();
  await m.signIn();
  m.state.identity = { ...identity, sub: 'B' };
  await assert.rejects(m.authoriseRead(), code('account_changed'));
  await assert.rejects(m.authoriseSend(), code('sign_in'));
  assert.equal(m.state.calls.length, 2);
});

test('Gmail blocks invalid recipients, header injection, missing thread context and duplicate sends', async () => {
  const m = fixture();
  await m.signIn();
  await m.authoriseSend();
  for (const changes of [{ to: 'x@example.test, y@example.test' }, { to: 'x@example.test\r\nCc: a@example.test' },
    { subject: draft.subject + '\nBcc: x@example.test' }, { subject: 'Other' }, { body: ' ' },
    { threadId: 't1' }, { threadId: 't1', inReplyTo: '<x@example.test>' }]) {
    await assert.rejects(m.send({ ...draft, ...changes }), MailError);
  }
  assert.equal(m.state.calls.length, 2);
  const sent = m.send(draft);
  await assert.rejects(m.send(draft), MailError);
  assert.deepEqual(await sent, { id: 'm1', threadId: 't1' });
  const { url, init } = m.state.calls.at(-1);
  assert.equal(url.href, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(init.method, 'POST');
  const { raw } = JSON.parse(init.body);
  assert.match(raw, /^[\w-]+$/);
  const [head, body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n');
  assert.ok(head.includes('To: ' + draft.to) && head.includes('From: ' + from) && head.includes('Subject: ' + draft.subject));
  assert.match(head, /Content-Type: text\/plain; charset=UTF-8/i);
  assert.equal(Buffer.from(body, 'base64').toString().replaceAll('\r\n', '\n'), draft.body);
  for (const call of m.state.calls) {
    assert.equal(call.init.credentials, 'omit');
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.init.referrerPolicy, 'no-referrer');
    assert.equal(new Headers(call.init.headers).get('Authorization'), 'Bearer simulated');
    assert.ok(!call.url.href.includes('simulated'));
  }
});

test('Gmail reads only listed test messages as plain text and binds replies to the open message', async () => {
  const m = fixture();
  await m.signIn();
  await m.authoriseRead();
  await assert.rejects(m.read('1'), code('selection'));
  const rows = await m.inbox();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].from, draft.to);
  assert.equal(rows[0].body, undefined);
  const list = m.state.calls[2].url;
  assert.equal(list.searchParams.get('maxResults'), '5');
  assert.equal(list.searchParams.get('labelIds'), 'INBOX');
  assert.match(list.searchParams.get('q'), /subject:.*Health Check test/);
  assert.ok(m.state.calls.slice(3).every(c => c.url.searchParams.get('format') === 'metadata'));
  await assert.rejects(m.read('2'), code('selection'));
  const letter = await m.read(rows[0].id);
  assert.equal(letter.body, 'Fictional reply ☕');
  assert.equal(letter.messageId, '<abc@example.test>');
  await m.authoriseSend();
  const reply = { ...draft, inReplyTo: letter.messageId, threadId: letter.threadId };
  await assert.rejects(m.send({ ...reply, to: 'other@example.test' }), code('reply'));
  await m.send(reply);
  const sent = JSON.parse(m.state.calls.at(-1).init.body);
  assert.equal(sent.threadId, 't1');
  const mime = Buffer.from(sent.raw, 'base64url').toString();
  assert.ok(mime.includes('In-Reply-To: ' + letter.messageId));
  assert.ok(mime.includes('References: ' + letter.messageId));
});

test('Gmail rejects attachments, HTML-only mail and changed headers without following links', async () => {
  const m = fixture();
  await m.signIn();
  await m.authoriseRead();
  for (const parts of [[plain, { ...plain, filename: 'item.txt' }], [plain, { ...html, body: { attachmentId: 'other' } }], [html]]) {
    m.state.messages = [sample('1', draft.subject, parts)];
    await m.inbox();
    await assert.rejects(m.read('1'), code('content'));
  }
  m.state.messages = [sample('1', 'Other')];
  await assert.rejects(m.read('1'), code('selection'));
  assert.ok(m.state.calls.every(({ url }) => !url.pathname.includes('attachments')));
});

test('Gmail redacts service errors, never automatically retries a send, and drops access after sign-out', async () => {
  const m = fixture();
  await m.signIn();
  await m.authoriseSend();
  m.state.fail = 503;
  await assert.rejects(m.send(draft), e => e instanceof MailError && e.status === 503 && !e.message.includes('private server'));
  assert.equal(m.state.calls.filter(c => c.init.method === 'POST').length, 1);
  await m.signOut();
  await assert.rejects(m.authoriseSend(), code('sign_in'));
  assert.equal(m.state.revoked, undefined);
  await m.signIn();
  await m.disconnect();
  assert.equal(m.state.revoked, true);
});

test('Gmail filters by the exact selected sender and stops at five metadata requests', async () => {
  const m = fixture();
  await m.signIn();
  await m.authoriseRead();
  await assert.rejects(m.inbox('a@example.test OR in:sent'), code('recipient'));
  m.state.messages = Array.from({ length: 8 }, (_, i) => sample(String(i + 1)));
  m.state.messages[0].payload.headers[0].value = 'different@example.test';
  m.state.messages[1].payload.headers[1].value = 'Invitation [Health Check test]';
  m.state.messages[2].labelIds = ['TRASH'];
  m.state.messages[3].sizeEstimate = 8000000;
  const list = await m.inbox('second@example.test');
  assert.match(m.state.calls[2].url.searchParams.get('q'), /from:second@example\.test/);
  assert.deepEqual(list.map(item => item.id), ['5']);
  assert.equal(m.state.calls.length, 2 + 1 + 5);
  await assert.rejects(m.read('1'), code('selection'));
  await assert.rejects(m.read('6'), code('selection'));
});

test('Gmail sign-out invalidates pending authorisation and incomplete inbox results', async () => {
  const m = fixture();
  await m.signIn();
  const late = m.authoriseSend();
  await assert.rejects(m.authoriseRead(), code('busy'));
  m.signOut();
  await assert.rejects(late, code('cancelled'));
  await assert.rejects(m.send(draft), code('permission'));
  await m.signIn();
  await m.authoriseRead();
  const stale = m.inbox();
  m.signOut();
  await assert.rejects(stale, code('cancelled'));
  await m.signIn();
  await m.authoriseRead();
  await assert.rejects(m.read('1'), code('selection'));
});

test('Gmail and draft review reject recovery phrases in the subject or body and permit a Drive report URL', async () => {
  const { validateDraft } = await import('../site/js/visit-model.mjs');
  const m = fixture();
  await m.signIn();
  await m.authoriseSend();
  const phrase = 'ABCD-2345-EFGH-6789-JKMN-PQRS-TVWX-YZ01';
  const link = 'https://drive.google.com/file/d/' + 'file'.repeat(10) + '/view?usp=sharing';
  for (const variant of [phrase, phrase.toLowerCase().replaceAll('-', ' '), phrase.replaceAll('-', '')]) {
    for (const part of [{ subject: draft.subject + ' ' + variant }, { body: link + '\n' + variant }]) {
      const blocked = { ...draft, ...part };
      assert.throws(() => validateDraft(blocked), /recovery phrase/);
      await assert.rejects(m.send(blocked), code('recovery_phrase'));
    }
  }
  assert.equal(m.state.calls.filter(c => c.init.method === 'POST').length, 0);
  const safe = { ...draft, body: 'Fictional report\n\n' + link };
  validateDraft(safe);
  assert.equal((await m.send(safe)).id, 'm1');
});
