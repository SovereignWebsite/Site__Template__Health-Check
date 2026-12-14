import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { main } from '../site/js/check-page.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { questions } from './helpers.mjs';

test('Check exposes read-only access and unlocking before the form', () => {
  const html = readFileSync(new URL('../site/check/index.html', import.meta.url), 'utf8');
  for (const id of ['inspect', 'open-history', 'passphrase', 'advanced', 'history']) {
    const position = html.indexOf('id="' + id + '"');
    assert.ok(position > 0 && position < html.indexOf('<form'));
  }
  assert.match(html, /visit\.css/);
  assert.match(html, /inspector\.css/);
});

// Small DOM and Google stand-ins exercise the same handlers as the full page.
async function page(t) {
  const prior = { document: globalThis.document, google: globalThis.google };
  t.after(() => {
    for (const [k, v] of Object.entries(prior)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, new Control());
    return nodes.get(id);
  };
  class Control {
    constructor(tag) { this.tag = tag; }
    ownerDocument = globalThis.document;
    children = [];
    get value() { return this.raw ?? ''; }
    set value(v) { this.raw = String(v); }
    handlers = {};
    get tHead() { return this.children.find(c => c.tag === 'thead'); }
    get textContent() { return this.children.map(c => c.textContent ?? c).join(' '); }
    set textContent(v) { this.children = [v]; }
    replaceChildren(...nodes) { this.children = nodes; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(k, v) { this[k] = v; if (k === 'id') nodes.set(v, this); }
    removeAttribute(k) { delete this[k]; }
    addEventListener(type, f) { this.handlers[type] = f; }
    focus() {}
    querySelectorAll(s) {
      const name = s.split('"')[1];
      return [...nodes.values()].filter(n => n.name === name && (!s.endsWith(':checked') || n.checked));
    }
    querySelector(s) { return s.startsWith('#') ? get(s.slice(1)) : this.querySelectorAll(s)[0]; }
  }
  globalThis.document = {
    createElement: tag => new Control(tag), getElementById: get,
    querySelectorAll: () => [get('demo'), get('google')],
  };
  for (const key of ['google', 'demo']) get(key).value = key;
  const sim = createRehearsal(), grants = [], writes = [];
  globalThis.google = { accounts: { oauth2: { ...sim.driveEnv.gis, initTokenClient(options) {
    grants.push(options.scope);
    return sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
  } } } };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).endsWith('/questions.json')) return Response.json({ questions });
    if (init.method && init.method !== 'GET') writes.push(init.method);
    return sim.driveEnv.fetch(url, init);
  });
  await main();
  const click = id => get(id).handlers.click();
  const save = () => get('check').handlers.submit({ preventDefault() {} });
  const signIn = async () => {
    get('google').checked = true;
    await get('google').handlers.change();
    assert.equal(get('inspect').disabled, true);
    await click('google-sign-in');
    assert.equal(get('inspect').disabled, false);
  };
  return { get, click, save, signIn, grants, writes };
}

test('Check inspects without writes, reuses the Drive grant and clears old snapshots on sign-out or failed unlock', async t => {
  const { get, click, save, signIn, grants, writes } = await page(t);
  const view = () => get('inspector-host').textContent;
  function details(node = get('inspector-host')) {
    if (node.tag === 'button' && node.textContent === 'Row details') return node.handlers.click();
    for (const child of node.children || []) details(child);
  }
  const pass = 'test words for this check';
  await signIn();
  assert.equal(grants.length, 1);
  assert.match(grants[0], /drive\.appdata .*drive\.file/, 'one consent: identity and Drive');
  await click('inspect');
  assert.match(view(), /No spreadsheet found/);
  await click('inspect');
  await click('open-history');
  assert.equal(grants.length, 1, 'no second consent');
  assert.deepEqual(writes, []);
  get('passphrase').value = pass;
  await click('fill');
  await save();
  assert.match(get('status').textContent, /Saved one row/);
  assert.equal(grants.length, 1);
  assert.match(view(), /4 encrypted/);
  assert.match(view(), /Added one row/);
  details();
  assert.match(view(), /Preview JSON/);
  assert.doesNotMatch(view(), /test words for this check|simulation-/);
  const count = writes.length;
  assert.ok(count > 0);
  await click('google-sign-out');
  assert.equal(view(), '');
  assert.equal(get('export-json').disabled, true);
  assert.equal(get('history-box').textContent.includes('synthetic'), false);
  await click('google-sign-in');
  await click('inspect');
  assert.match(view(), /4 encrypted/);
  details();
  assert.doesNotMatch(view(), /Preview JSON/);
  get('passphrase').value = pass;
  await click('open-history');
  await click('inspect');
  details();
  assert.match(view(), /Preview JSON/);
  get('passphrase').value = 'wrong phrase for this check';
  await click('open-history');
  assert.equal(view(), '');
  assert.equal(get('export-json').disabled, true);
  assert.equal(grants.length, 2, 'one consent per sign-in');
  assert.equal(writes.length, count);
});

test('Check demo writes a simulated row and shows the updated inspector without Google', async t => {
  const { get, click, save, grants, writes } = await page(t);
  await click('inspect');
  await click('fill');
  await save();
  assert.match(get('inspector-host').textContent, /4 encrypted/);
  assert.deepEqual(grants, []);
  assert.deepEqual(writes, []);
});
