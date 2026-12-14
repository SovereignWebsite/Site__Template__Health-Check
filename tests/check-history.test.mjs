import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { main, openHistory } from '../site/js/check-page.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createUserKey } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { questions } from './helpers.mjs';

const passphrase = 'synthetic check history test';
function harness(t) {
  const sim = createRehearsal();
  const real = sim.driveEnv.fetch;
  const writes = [];
  t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
  const env = { ...sim.driveEnv, fetch(url, init) {
    if (init.method && init.method !== 'GET') writes.push(init.method);
    return real(url, init);
  } };
  return {
    writes,
    async session() {
      const store = new GoogleStore({ clientId: sim.driveClientId }, { questions, env });
      await store.signIn();
      return store;
    },
  };
}

test('Check: opening empty Drive history creates nothing and a later Save can initialise a sheet', async t => {
  const { session, writes } = harness(t);
  const store = await session();
  assert.deepEqual(await openHistory(store, ''), []);
  assert.equal(store.key, null);
  assert.equal(store.hasSheet, false);
  assert.deepEqual(writes, []);
  await store.grantDrive();
  const made = await createUserKey(passphrase, store.keyOwner);
  await store.saveKey(made.wrapped);
  store.useKey(made.key);
  const { response } = syntheticUsers(questions, 1)[0];
  await store.saveResponse(response);
  assert.ok(writes.length);
  const count = writes.length;

  const next = await session();
  const restored = await openHistory(next, passphrase);
  assert.equal(restored.length, 1);
  assert.deepEqual(restored[0].answers, response.answers);
  assert.ok(next.key);
  await assert.rejects(openHistory(next, 'incorrect test passphrase'), { code: 'key_open_failed' });
  assert.equal(next.key, null);
  assert.equal(writes.length, count);
});

test('Check: open history bypasses form submission, and exports and automatic passphrases are guarded', () => {
  const html = readFileSync(new URL('../site/check/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../site/js/check-page.mjs', import.meta.url), 'utf8');
  assert.match(html, /type="button" id="open-history"[^>]+>Open history without saving/);
  assert.match(js, /if \(store.mode === 'demo' && !passphrase.value\) passphrase.value = person.passphrase/);
  assert.match(js, /if \(!store.user \|\| !store.key\) return/);
});

test('Check: a pending sign-in blocks switches and the next mode clears all answers and credentials', async t => {
  const saved = { document: globalThis.document, google: globalThis.google };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  class Control {
    ownerDocument = globalThis.document;
    handlers = {};
    children = [];
    value = '';
    replaceChildren(...nodes) { this.children = nodes; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(key, value) { this[key] = value; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
  }
  const nodes = {};
  const get = id => nodes[id] ||= new Control();
  globalThis.document = {
    createElement: () => new Control(),
    getElementById: get,
    querySelectorAll: () => [get('demo'), get('google')],
  };
  for (const mode of ['demo', 'google']) get(mode).value = mode;
  let grant;
  globalThis.google = { accounts: { oauth2: { initTokenClient: cfg => ({
    requestAccessToken() { grant = () => cfg.callback({ scope: cfg.scope, access_token: 'simulation', expires_in: 600 }); },
  }) } } };
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).endsWith('/questions.json')) return Response.json({ questions });
    assert.equal(String(url), 'https://www.googleapis.com/oauth2/v3/userinfo');
    return Response.json({ sub: 'test', email: 'test@example.org' });
  });
  await main();
  const change = mode => { get(mode).checked = true; return get(mode).handlers.change(); };
  get('passphrase').value = passphrase;
  const first = get('questions').children[0];
  await change('google');
  assert.equal(get('passphrase').value, '');
  assert.notEqual(get('questions').children[0], first);
  const pending = get('google-sign-in').handlers.click();
  assert.equal(get('mode-switch').disabled, true);
  await change('demo');
  grant();
  await pending;
  assert.equal(get('google').checked, true);
  assert.match(get('google-status').textContent, /test@example.org/);
  get('passphrase').value = passphrase;
  await change('demo');
  assert.equal(get('google-status').textContent, '');
  assert.equal(get('passphrase').value, '');
  assert.equal(get('open-history').hidden, true);
  assert.equal(get('export-json').disabled, true);
});

test('R6-04: the original check lists saved dates in words, as the rest of the site does; what is stored is unchanged', async () => {
  const { renderHistory, checkDate, checkDay, toCSV } = await import('../site/api/latest/results.mjs');
  class El {
    children = [];
    constructor(tag, doc) { this.tag = tag; this.ownerDocument = doc; }
    setAttribute(k, v) { this[k] = v; }
    set textContent(v) { this.children = [String(v)]; }
    get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
    append(...c) { this.children.push(...c); if (this.tag === 'table') this.tHead = c.find(x => x.tag === 'thead') ?? this.tHead; }
    replaceChildren(...c) { this.children = c; }
    all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap(c => c instanceof El ? c.all(tag) : [])]; }
  }
  const doc = { createElement: tag => new El(tag, doc) };
  const [a, b] = syntheticUsers(questions, 2).map(u => u.response);
  const rows = [{ ...a, savedAt: '2026-12-11T09:30:12.000Z' }, { ...b, savedAt: '2026-12-13T06:14:09.123Z' }];
  const stored = structuredClone(rows);
  const box = new El('div', doc);
  renderHistory(box, questions, rows);
  const text = box.textContent;
  assert.doesNotMatch(text, /\d{4}-\d\d-\d\d/);
  assert.match(text, new RegExp(`2 saved responses, from ${checkDay(rows[0].savedAt)} to ${checkDay(rows[1].savedAt)}\\.`));
  assert.match(checkDay(rows[1].savedAt), /^1[23] Dec 2026$/);
  const saved = box.all('tbody')[0].all('tr').map(tr => tr.all('td')[0].textContent);
  assert.deepEqual(saved, rows.map(r => checkDate(r.savedAt)));
  assert.match(saved[1], /^\d{1,2} Dec 2026, \d\d:\d\d$/);
  renderHistory(box, questions, rows.slice(1));
  assert.match(box.textContent, new RegExp(`1 saved response, on ${checkDay(rows[1].savedAt)}\\.`));
  assert.deepEqual(rows, stored);
  assert.match(toCSV(questions, rows), /2026-12-13T06:14:09\.123Z/);
});
