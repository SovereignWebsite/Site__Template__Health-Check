import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInspector } from '../site/js/inspector.mjs';
import { toCSV, checkDate } from '../site/api/latest/results.mjs';
import { questions } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createUserKey } from '../site/api/latest/crypto.mjs';

class Element {
  children = [];
  attrs = {};
  handlers = {};
  constructor(tag) { this.tag = tag; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  set textContent(value) { this.replaceChildren(String(value)); }
  get textContent() { return this.children.map(x => x.textContent ?? x).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  click() { this.handlers.click?.(); this.clicked = true; }
  remove() { this.removed = true; }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap(x => x instanceof Element ? x.all(tag) : [])]; }
}
const document = () => ({ createElement: tag => new Element(tag), body: new Element('body') });

test('inspection before unlock shows the real stored values for both layouts without exposing the key', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Inspector contacted the network'));
  const sim = createRehearsal();
  const store = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await store.signIn();
  await store.grantDrive();
  const { key, wrapped } = await createUserKey('Synthetic test phrase', store.keyOwner);
  await store.saveKey(wrapped);
  store.useKey(key);
  const [first, second] = syntheticUsers(questions, 2);
  await store.saveResponse(first.response);
  await store.saveResponse(second.response, { encryptAll: true });
  store.useKey(null);
  const snapshot = await store.inspectStorage();
  const panel = renderInspector(document(), snapshot, { questions, responses: await store.listResponses() });
  assert.match(panel.textContent, /File present/);
  assert.match(panel.textContent, /health-check-config\.json/);
  assert.match(panel.textContent, /health-check-key\.json/);
  assert.ok(!panel.textContent.includes(wrapped.wrappedKey));
  assert.equal(panel.all('a').length, 0);
  assert.equal(panel.all('td').length,38);
  panel.all('button').find(b => b.textContent === 'As saved').click();
  assert.equal(panel.all('td').length,44);
  panel.all('td')[0].all('button')[0].click();
  assert.ok(panel.all('output')[0].textContent.includes(snapshot.rows[0][0]));
  panel.all('button').find(b => b.textContent === 'Compare').click();
  assert.match(panel.textContent,/Locked/);
  // R5-02: columns are named as History names checks, with the date in words; never the sheet row as a bare number.
  const heads = p => p.all('th').filter(x => x.attrs.scope === 'col').map(x => x.textContent).slice(1);
  const listed = await store.listResponses();
  assert.deepEqual(heads(panel), snapshot.rows.map(r => 'Check ' + (listed.findIndex(x => x.id === r[snapshot.headers.indexOf('response_id')]) + 1) + '\n' + checkDate(r[snapshot.headers.indexOf('saved_at')])));
  assert.match(heads(panel)[0], /^Check 1\n\d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d$/);
  const unopened = renderInspector(document(), snapshot, { questions });
  unopened.all('button').find(b => b.textContent === 'Compare').click();
  assert.deepEqual(heads(unopened).map(t => t.split('\n')[1]), ['row 2', 'row 3']);
  panel.all('button').find(b => b.textContent === 'Row details').click();
  assert.equal(panel.all('button').length, 4);
  const columns = () => panel.all('th').filter(x => x.attrs.scope === 'row').map(x => x.textContent);
  const values = () => panel.all('td').map(td => td.all('code')[0].textContent);
  assert.equal(columns()[0], '_row');
  assert.deepEqual(columns(), snapshot.headers);
  assert.deepEqual(values(), snapshot.rows[1].map(String));
  assert.match(panel.textContent, /Row 3 · 18 encrypted · 4 clear/);
  assert.equal(panel.all('details').length, 19);
  assert.match(panel.textContent, /unlock this response/);
  const [select] = panel.all('select');
  assert.equal(select.value, '1');
  select.value = '0';
  select.handlers.change();
  assert.deepEqual(values(), snapshot.rows[0].map(String));
  assert.equal(panel.all('button').length, 4);
});

const snapshot = {
  tab: 'data', sheetId: 'abc_123-xy', keyFile: 'k.json', configFile: 'c.json', hasKey: false,
  headers: ['response_id', 'saved_at', 'label', 'x'],
  rows: [['other', '2026-01-02', 'Other', 'enc2:iv:two'], ['id', '2026-01-01', 'Synthetic', 'enc2:iv:one']],
};
test('only a live sheet with a valid ID gets a link, and untrusted text stays inert', () => {
  const live = renderInspector(document(), snapshot, { questions, live: true, events: ['<img src=x>', 'Loaded'] });
  assert.equal(live.all('img').length, 0);
  assert.equal(live.all('li')[0].textContent, '<img src=x>');
  assert.match(live.textContent, /File absent/);
  assert.equal(live.all('a').length, 1);
  assert.deepEqual(live.all('a')[0].attrs, {
    href: 'https://docs.google.com/spreadsheets/d/abc_123-xy/edit', target: '_blank', rel: 'noopener noreferrer',
  });
  for (const sheetId of [null, 'demo', '../other', 'x?file=123', 'x#tag', 'https://example.org', 'x'.repeat(257)]) {
    const empty = renderInspector(document(), { ...snapshot, sheetId, rows: [] }, { questions, live: true });
    assert.equal(empty.all('a').length, 0);
    assert.match(empty.textContent, /No saved rows/);
    assert.equal(empty.all('select').length, 0);
  }
});

test('only matching unlocked answers become local JSON and CSV, and each download equals its preview', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const blobs = [];
  t.mock.method(URL, 'createObjectURL', blob => { blobs.push(blob); return 'blob:fake'; });
  t.mock.method(globalThis, 'setTimeout', fn => fn());
  const doc = document();
  const item = { id: 'id', savedAt: '2026-01-01', label: 'Synthetic', answers: { x: '=text' } };
  const fields = [{ id: 'x', text: 'Test field' }];
  const render = response => renderInspector(doc, snapshot, { questions: fields, responses: [response], selectedIndex: 1 });
  for (const change of [{ savedAt: 'later' }, { label: 'changed' }, { locked: ['x'] }, { answers: { x: 'enc2:hidden' } }, { answers: {} }]) {
    assert.equal(render({ ...item, ...change }).all('pre').length, 0);
  }
  const panel = render(item);
  assert.equal(blobs.length, 0);
  const [json, csv] = panel.all('pre').map(node => node.textContent);
  assert.deepEqual(JSON.parse(json).responses, [item]);
  assert.equal(csv, toCSV(fields, [item]));
  assert.match(csv, /'=text/);
  for (const button of panel.all('button').filter(b=>b.textContent.startsWith('Download'))) button.click();
  assert.deepEqual(await Promise.all(blobs.map(blob => blob.text())), [json, csv]);
  assert.deepEqual(doc.body.all('a').map(a => a.download), ['health-check.json', 'health-check.csv']);
  assert.ok(doc.body.all('a').every(a => a.clicked && a.removed));
  const [select] = panel.all('select');
  select.value = '0';
  select.handlers.change();
  assert.equal(panel.all('pre').length, 0);
  assert.equal(panel.all('button').length, 4);
});

// R5-07: the spreadsheet view and Row details write the saved date in words, as the rest of the site; the stored
// value stays visible (the cell's note, Row details, As saved) and the snapshot itself is not changed.
test('R5-07: saved dates read "13 Dec 2026, 06:14" on screen while the stored cells stay identical', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Inspector contacted the network'));
  const sim = createRehearsal();
  const store = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await store.signIn();
  await store.grantDrive();
  const { key, wrapped } = await createUserKey('Synthetic test phrase', store.keyOwner);
  await store.saveKey(wrapped);
  store.useKey(key);
  const [first] = syntheticUsers(questions, 1);
  // 06:14 on 13 Dec in the machine's own time zone (the page shows local time), so the day is 13 Dec everywhere.
  const savedAt = new Date(2026, 11, 13, 6, 14, 9, 123).toISOString();
  await store.saveResponse({ ...first.response, savedAt });
  const snapshot = await store.inspectStorage();
  const stored = structuredClone(snapshot);
  const responses = await store.listResponses();
  const panel = renderInspector(document(), snapshot, { questions, responses });
  const shown = checkDate(savedAt);
  assert.equal(shown, '13 Dec 2026, 06:14');
  const at = snapshot.headers.indexOf('saved_at');
  const cell = () => panel.all('button').find(b => (b.attrs['aria-label'] ?? '').includes(' saved_at '));
  // Spreadsheet: the date in words, never the numeric form; selecting the cell shows the stored value too.
  assert.equal(cell().textContent, shown);
  assert.doesNotMatch(panel.textContent, /\d\d\/\d\d\/\d{4}/);
  cell().click();
  assert.ok(panel.all('output')[0].textContent.endsWith(shown + ' · stored as ' + savedAt));
  // As saved stays raw: the exact stored value.
  panel.all('button').find(b => b.textContent === 'As saved').click();
  assert.equal(cell().textContent, savedAt);
  // Row details: the option names the date in words; the stored value is kept below it, exactly.
  panel.all('button').find(b => b.textContent === 'Row details').click();
  const [select] = panel.all('select');
  assert.match(select.all('option')[0].textContent, new RegExp('^Row 2 · ' + shown + ' · '));
  const row = panel.all('tr').find(tr => tr.all('th')[0]?.textContent === 'saved_at');
  const td = row.all('td')[0];
  assert.equal(td.all('span').find(s => s.attrs.class === 'inspect-when').textContent, shown);
  assert.equal(td.all('code')[0].textContent, savedAt);
  // What is stored, and so what is written and exported, is unchanged.
  assert.deepEqual(snapshot, stored);
  assert.equal(snapshot.rows[0][at], savedAt);
  assert.equal((await store.listResponses())[0].savedAt, savedAt);
  assert.match(toCSV(questions, responses), new RegExp(savedAt.replaceAll('.', '\\.')));
});

test('R6-02: a view button stays in the document when pressed, so keyboard focus stays on it', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Inspector contacted the network'));
  const sim = createRehearsal();
  const store = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await store.signIn();
  await store.grantDrive();
  const { key, wrapped } = await createUserKey('Synthetic test phrase', store.keyOwner);
  await store.saveKey(wrapped);
  store.useKey(key);
  const [first, second] = syntheticUsers(questions, 2);
  await store.saveResponse(first.response);
  await store.saveResponse(second.response);
  const snapshot = await store.inspectStorage();
  // A shim that counts how often each node is put into a parent: a node put in again would have left the
  // document for a moment, which in a browser drops focus to the body.
  const inserted = new Map();
  const count = nodes => nodes.forEach(n => inserted.set(n, (inserted.get(n) ?? 0) + 1));
  const doc = { createElement: tag => {
    const node = new Element(tag);
    const { append, replaceChildren } = node;
    node.append = (...c) => { count(c); append.apply(node, c); };
    node.replaceChildren = (...c) => { count(c); replaceChildren.apply(node, c); };
    return node;
  } };
  const panel = renderInspector(doc, snapshot, { questions, responses: await store.listResponses() });
  const [modes] = panel.all('div').filter(d => d.attrs.role === 'group');
  const tabs = modes.all('button');
  const book = panel.all('div').find(d => d.children[0] === modes);
  assert.deepEqual(tabs.map(b => b.textContent), ['Spreadsheet', 'Compare', 'As saved', 'Row details']);
  const pressed = () => tabs.map(b => b.attrs['aria-pressed']);
  assert.deepEqual(pressed(), ['true', 'false', 'false', 'false']);
  for (const [i, name] of [[1, 'Compare'], [2, 'As saved'], [3, 'Row details'], [0, 'Spreadsheet'], [1, 'Compare']]) {
    tabs[i].click();
    assert.equal(book.children[0], modes, name);
    assert.deepEqual(modes.children, tabs, name);
    assert.deepEqual(pressed(), tabs.map((_, j) => String(i === j)), name);
  }
  assert.equal(inserted.get(modes), 1);
  tabs.forEach(b => assert.equal(inserted.get(b), 1));
  assert.match(panel.textContent, /Checks side by side/);
});
