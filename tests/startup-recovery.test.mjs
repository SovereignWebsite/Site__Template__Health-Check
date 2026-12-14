// Exercise the classic guard and the entry together. Replace only the I/O boundaries.
// Tests for the real release pin and each file's digest live in g17-pin.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../site/js/' + name, import.meta.url), 'utf8');
const guard = source('load-guard.js');
const entry = source('visit-page.mjs').replace(/^import .*$/gm, '').replace("import('./visit.mjs')", 'openVisit()');

function startup({ mode = 'google', origin = 'https://site.test', fail, example = false } = {}) {
  const listeners = {}, calls = [], progress = [];
  let timer;
  const make = tag => ({
    tag, children: [], dataset: {}, role: '', text: '',
    append(...items) { this.children.push(...items); },
    prepend(item) { item.parentNode = this; this.children.unshift(item); },
    replaceChildren(...items) { this.children = items; },
    setAttribute(name, value) { this[name] = value; },
    set textContent(value) { this.text = value; this.children = []; },
    get textContent() { return this.text; },
    querySelector() { return this.children[0]; },
  });
  const screen = make('div'), status = make('p');
  const document = {
    body: { dataset: { mode } }, readyState: 'interactive',
    createElement: make, getElementById: id => ({ screen, status })[id],
    querySelector: selector => screen.children.find(c => (selector.includes('loading') ? 'loading' : 'stage') in c.dataset),
    addEventListener: (type, cb) => { listeners[type] = cb; },
    dispatchEvent: event => listeners[event.type](),
  };
  const step = (name, result) => async () => {
    calls.push(name);
    const [line, bar] = screen.children;
    progress.push([line.textContent, bar.value, bar.max]);
    if (name === fail) throw Error('private detail');
    return result;
  };
  const search = '?private=discard-me&retry=123' + (example ? '&example=1' : '');
  const context = vm.createContext({
    document, Event, URLSearchParams, location: { origin, search, hash: '#private' }, liveOrigin: 'https://site.test',
    setTimeout: cb => { timer = cb; }, addEventListener() {},
    verifyRelease: step('verify', []), preloadRelease: step('preload'), loadGis: step('gis'),
    openVisit: step('interface', { mountVisit: step('mount') }), loadQuestions: step('questions', []),
  });
  vm.runInContext(guard, context);
  const ready = vm.runInContext('(async () => {' + entry + '})();', context);
  const links = () => screen.children.flatMap(box => box.children.map(link => link.href));
  return { ready, timer, progress, calls, links, status, screen };
}

const stages = ['verify', 'preload', 'gis', 'interface', 'questions', 'mount'];
const reasons = [/download or verify/, /verified libraries/, /Google sign-in/, /interface/, /questionnaire/, /visit could not start/];
for (const [index, fail] of stages.entries()) {
  test('a failure at ' + fail + ' stops and offers a clean user-initiated retry', async () => {
    const page = startup({ fail });
    await page.ready;
    page.timer();
    assert.deepEqual(page.calls, stages.slice(0, index + 1));
    assert.match(page.status.textContent, reasons[index]);
    assert.doesNotMatch(page.status.textContent + page.screen.textContent, /private detail/);
    assert.equal(page.status.role, 'alert');
    assert.equal(page.screen.inert, false);
    assert.match(page.links()[0], /^\.\.\/google\/\?retry=\d+$/);
    assert.deepEqual(page.links().slice(1), ['../designs/lab/?design=2', '../']);
  });
}

test('a slow download offers a way out while keeping the current step visible', async () => {
  const page = startup();
  page.timer();
  assert.equal(page.links().length, 3);
  await page.ready;
  assert.deepEqual(page.calls, stages);
  for (const [i, [text, value, max]] of page.progress.entries()) {
    assert.ok(text.startsWith('Step ' + (i + 1) + ' of 6'));
    assert.deepEqual([value, max], [i, 6]);
  }
});

test('a simulation retry keeps only the sample selector, and no off-origin page loads Google', async () => {
  for (const example of [true, false]) {
    const page = startup({ mode: 'rehearsal', example, fail: 'questions' });
    await page.ready;
    assert.deepEqual(page.calls, ['verify', 'preload', 'interface', 'questions']);
    assert.equal(page.progress[0][2], 5);
    assert.match(page.links()[0], example ? /^\.\.\/visit\/\?example=1&retry=\d+$/ : /^\.\.\/visit\/\?retry=\d+$/);
  }
  const fork = startup({ origin: 'https://fork.test' });
  await fork.ready;
  assert.equal(fork.calls.includes('gis'), false);
});
