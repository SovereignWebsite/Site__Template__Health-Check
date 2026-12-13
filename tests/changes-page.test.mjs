// The "What changed" page (site/js/changes-page.mjs): a timeline from /changes.json, built with textContent only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start, groupByVersion, formatDate, commitUrl, matches, REPO } from '../site/js/changes-page.mjs';

class Element {
  children = [];
  attrs = {};
  handlers = {};
  hidden = false;
  open = false;
  className = '';
  constructor(tag) { this.tag = tag; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  set textContent(value) { this.children = [String(value)]; }
  get textContent() { return this.children.map((x) => (typeof x === 'string' ? x : x.textContent)).join(''); }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap((x) => (x instanceof Element ? x.all(tag) : []))]; }
}
function page() {
  const ids = { changes: new Element('div'), current: new Element('dl'), filter: new Element('div'), q: new Element('input'), count: new Element('p') };
  ids.filter.hidden = true;
  ids.q.value = '';
  return { ids, doc: { createElement: (t) => new Element(t), getElementById: (id) => ids[id] ?? null } };
}
const ok = (body) => async (url, opts) => { assert.equal(url, '/changes.json'); assert.equal(opts.cache, 'no-cache'); return { ok: true, status: 200, json: async () => body }; };

const sample = {
  version: 'v0.1.19', commit: 'b496f09', date: '2026-12-13', repository: REPO,
  changes: [
    { version: 'v0.1.19', commit: 'b496f09', date: '2026-12-13', what: 'History lists visits by date', detail: 'Back-dated sample checks were out of order.' },
    { version: 'v0.1.19', commit: 'fb781ec', date: '2026-12-12', what: 'Show the <b>signed-in</b> name', detail: '<img src=x onerror=alert(1)> stays text' },
    { version: 'v0.1.18', commit: '4738b6b', date: '2026-12-11', what: 'Keys: gen 3 key in place' },
    { version: 'v0.1.17', commit: 'not a hash', date: 'soon', what: 'An odd entry' },
    { version: 'v0.1.17', commit: '1234567', date: '2026-12-10' },
  ],
};

test('groups the changes by version in file order and skips entries without a title', () => {
  const g = groupByVersion(sample.changes);
  assert.deepEqual(g.map((x) => [x.version, x.changes.length]), [['v0.1.19', 2], ['v0.1.18', 1], ['v0.1.17', 1]]);
  assert.deepEqual(groupByVersion(undefined), []);
  assert.equal(formatDate('2026-12-13'), '13 Dec 2026');
  assert.equal(formatDate('soon'), 'soon');
  assert.equal(commitUrl('b496f09', REPO), `${REPO}/commit/b496f09`);
  assert.equal(commitUrl('b496f09', 'javascript:alert(1)'), `${REPO}/commit/b496f09`);
  assert.equal(commitUrl('local', REPO), '');
  assert.ok(matches(sample.changes[0], 'back-dated ORDER'));
  assert.ok(!matches(sample.changes[0], 'keys'));
});

test('renders the current version, a timeline with commit links and collapsed detail', async () => {
  const { doc, ids } = page();
  const view = await start(doc, ok(sample));
  assert.equal(view.items.length, 4);
  assert.match(ids.current.textContent, /v0\.1\.19/);
  const head = ids.current.all('a')[0];
  assert.equal(head.attrs.href, `${REPO}/commit/b496f09`);
  const sections = ids.changes.children;
  assert.deepEqual(sections.map((s) => s.all('h2')[0].textContent), ['v0.1.19', 'v0.1.18', 'v0.1.17']);
  assert.match(sections[0].textContent, /This version/);
  assert.match(sections[0].textContent, /2 changes, 13 Dec 2026/);
  const links = ids.changes.all('a').map((a) => a.attrs.href);
  assert.deepEqual(links, ['b496f09', 'fb781ec', '4738b6b'].map((h) => `${REPO}/commit/${h}`));
  const details = ids.changes.all('details');
  assert.equal(details.length, 2);
  assert.ok(details.every((d) => !d.open && d.all('summary')[0].textContent === 'Details'));
  assert.equal(ids.changes.all('time')[0].attrs.datetime, '2026-12-13');
  assert.equal(ids.filter.hidden, false);
  assert.equal(ids.count.textContent, '4 changes in 3 versions');
});

test('text from the file stays text: markup is never parsed and the module has no innerHTML', async () => {
  const { doc, ids } = page();
  await start(doc, ok(sample));
  const tags = new Set(ids.changes.all('img').concat(ids.changes.all('b')));
  assert.equal(tags.size, 0);
  assert.equal(ids.changes.all('h3')[1].children[0], 'Show the <b>signed-in</b> name');
  assert.equal(ids.changes.all('details')[1].all('p')[0].children[0], '<img src=x onerror=alert(1)> stays text');
  const src = readFileSync(new URL('../site/js/changes-page.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser/);
});

test('the filter hides what does not match, opens a detail that matched and counts', async () => {
  const { doc, ids } = page();
  const view = await start(doc, ok(sample));
  ids.q.value = 'back-dated';
  ids.q.handlers.input();
  assert.deepEqual(view.items.map((i) => i.node.hidden), [false, true, true, true]);
  assert.deepEqual(view.sections.map((s) => s.hidden), [false, true, true]);
  assert.equal(view.items[0].details.open, true);
  assert.equal(ids.count.textContent, '1 change of 4 match');
  ids.q.value = 'keys';
  ids.q.handlers.input();
  assert.equal(view.items[2].node.hidden, false);
  ids.q.value = '';
  ids.q.handlers.input();
  assert.ok(view.items.every((i) => !i.node.hidden && !(i.details?.open)));
});

test('a failed fetch, an error status or bad JSON shows a calm message with the raw link', async () => {
  for (const fetchFn of [async () => { throw TypeError('offline'); }, async () => ({ ok: false, status: 404 }), async () => ({ ok: true, json: async () => { throw SyntaxError('bad'); } })]) {
    const { doc, ids } = page();
    assert.equal(await start(doc, fetchFn), null);
    assert.match(ids.changes.textContent, /could not be loaded/);
    assert.equal(ids.changes.all('a')[0].attrs.href, '../changes.json');
    assert.equal(ids.filter.hidden, true);
  }
});

test('an empty list says so', async () => {
  const { doc, ids } = page();
  await start(doc, ok({ version: 'v0.0.0', commit: 'local', date: '2026-12-13', changes: [] }));
  assert.match(ids.changes.textContent, /No changes are listed/);
  assert.equal(ids.current.all('a').length, 0);
  assert.equal(ids.filter.hidden, true);
});
