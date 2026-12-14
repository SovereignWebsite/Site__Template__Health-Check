// Exercise the classic guard and the entry together. Replace only the I/O boundaries.
// Tests for the real release pin and each file's digest live in g17-pin.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../site/js/' + name, import.meta.url), 'utf8');
const guard = source('load-guard.js');
const entry = source('visit-page.mjs').replace(/^import .*$/gm, '').replace(/import\((?:\/\* preload \*\/ )?'\.\/visit\.mjs'\)/, 'openVisit()');

function startup({ mode = 'google', origin = 'https://site.test', fail, example = false } = {}) {
  const listeners = {}, calls = [], progress = [];
  let timer;
  const make = tag => ({
    tag, children: [], dataset: {}, role: '', text: '',
    append(...items) { this.children.push(...items); },
    prepend(item) { item.parentNode = this; this.children.unshift(item); },
    replaceChildren(...items) { this.children = items; },
    setAttribute(name, value) { this[name] = value; },
    set textContent(value) { this.text = value; this.children = []; (this.history ??= []).push(value); },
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
  // The questions start downloading alongside the G17 check (before the first stage), so the call comes first; a
  // failure surfaces when the entry waits for them, at the "Reading the questions" stage.
  const questions = () => {
    calls.push('questions');
    if (fail === 'questions') return Promise.reject(Error('private detail'));
    return Promise.resolve([]);
  };
  const search = '?private=discard-me&retry=123' + (example ? '&example=' + example : '');
  const context = vm.createContext({
    document, Event, URLSearchParams, location: { origin, search, hash: '#private' }, liveOrigin: 'https://site.test',
    setTimeout: cb => { timer = cb; }, addEventListener() {},
    verifyRelease: step('verify', []), preloadRelease: step('preload'), loadGis: step('gis'),
    openVisit: step('interface', { mountVisit: step('mount') }), loadQuestions: questions,
    // The B20 timeline hook (timeline-recorder.mjs): recording only, no I/O of its own.
    startTimeline() {}, mark() {},
  });
  vm.runInContext(guard, context);
  const ready = vm.runInContext('(async () => {' + entry + '})();', context);
  const links = () => screen.children.flatMap(box => box.children.map(link => link.href));
  return { ready, timer, progress, calls, links, status, screen, label: () => screen.children.find(c => 'stage' in c.dataset) };
}

const stages = ['questions', 'verify', 'preload', 'gis', 'interface', 'mount'];
// What has been called when each step fails (the questions were requested first, and fail when awaited).
const upTo = { verify: ['questions', 'verify'], preload: ['questions', 'verify', 'preload'],
  interface: ['questions', 'verify', 'preload', 'gis', 'interface'], questions: ['questions', 'verify', 'preload', 'gis', 'interface'],
  mount: stages };
const reasons = { verify: /download or verify/, preload: /verified libraries/, interface: /interface/, questions: /questionnaire/, mount: /visit could not start/ };
for (const fail of Object.keys(upTo)) {
  test('a failure at ' + fail + ' stops and offers a clean user-initiated retry', async () => {
    const page = startup({ fail });
    await page.ready;
    page.timer();
    assert.deepEqual(page.calls, upTo[fail]);
    assert.match(page.status.textContent, reasons[fail]);
    assert.doesNotMatch(page.status.textContent + page.screen.textContent, /private detail/);
    assert.equal(page.status.role, 'alert');
    assert.equal(page.screen.inert, false);
    assert.match(page.links()[0], /^\.\.\/google\/\?retry=\d+$/);
    assert.deepEqual(page.links().slice(1), ['../visit/?example=sam', '../']);
  });
}

test('Google sign-in failing to load is not fatal: the visit still opens and says why sign-in is missing', async () => {
  const page = startup({ fail: 'gis' });
  await page.ready;
  assert.deepEqual(page.calls, stages);
  assert.match(page.status.textContent, /Google is unavailable/);
  assert.notEqual(page.status.role, 'alert');
});

test('a slow download offers a way out while keeping the current step visible', async () => {
  const page = startup();
  page.timer();
  assert.equal(page.links().length, 3);
  await page.ready;
  assert.deepEqual(page.calls, stages);
  assert.deepEqual(page.label().history.map(t => t.slice(0, 11)), [1, 2, 3, 4, 5, 6].map(i => 'Step ' + i + ' of 6'));
  for (const [text, value, max] of page.progress) if (text) assert.deepEqual([max, text.startsWith('Step ' + (value + 1) + ' of 6')], [6, true]);
});

test('a simulation retry keeps only a known sample name (review HC52-2), and no off-origin page loads Google', async () => {
  for (const example of ['1', 'sam', 'jo', 'evil', false]) {
    const page = startup({ mode: 'rehearsal', example, fail: 'questions' });
    await page.ready;
    assert.deepEqual(page.calls, ['questions', 'verify', 'preload', 'interface']);
    assert.equal(page.progress[0][2], 5);
    assert.match(page.status.textContent, /questionnaire/);
    const kept = ['1', 'sam', 'jo'].includes(example);
    assert.match(page.links()[0], kept ? new RegExp(`^\\.\\./visit/\\?example=${example}&retry=\\d+$`) : /^\.\.\/visit\/\?retry=\d+$/, String(example));
  }
  const fork = startup({ origin: 'https://fork.test' });
  await fork.ready;
  assert.equal(fork.calls.includes('gis'), false);
});
