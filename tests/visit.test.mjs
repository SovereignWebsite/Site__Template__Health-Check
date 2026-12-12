import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { driveClientId, liveOrigin } from '../site/js/visit-config.mjs';
import { questions } from './helpers.mjs';
import { mountVisit } from '../site/js/visit.mjs';
import { sections } from '../site/js/questionnaire.mjs';

// Exercise the page controller with its real stores and the in-memory Google rehearsal.
// This small DOM models controls and events only. Layout needs a separate browser check.
class Element {
  children = [];
  attributes = new Map();
  handlers = new Map();
  disabled = false;
  checked = false;
  value = '';
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  setAttribute(key, value) {
    this.attributes.set(key, String(value));
    if (['type', 'value', 'name', 'id'].includes(key)) this[key] = String(value);
    if (['checked', 'disabled', 'hidden', 'inert'].includes(key)) this[key] = true;
  }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(String(value)); }
  append(...children) {
    this.children.push(...children);
    if (this.tagName === 'TEXTAREA') this.value = this.textContent;
  }
  replaceChildren(...children) { this.children = children; }
  focus() {}
  addEventListener(type, fn) {
    assert.ok(!this.handlers.has(type), 'Duplicate listener on a test control');
    this.handlers.set(type, fn);
  }
  emit(type) { return this.handlers.get(type)?.({ target: this, currentTarget: this }); }
  controls() {
    if (this.hidden || this.inert) return [];
    return [this, ...this.children.flatMap(child => child instanceof Element ? child.controls() : [])];
  }
}

async function visit(t, live = false, origin = liveOrigin) {
  if (!live) {
    const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
    t.after(() => assert.equal(network.mock.callCount(), 0));
  }
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  const document = { location: { origin }, getElementById: id => boxes[id], createElement: tag => new Element(tag) };
  await mountVisit(document, questions, live);
  const controls = () => Object.values(boxes).flatMap(box => box.controls());
  const buttons = () => controls().filter(e => e.tagName === 'BUTTON');
  function name(e) {
    if (!(e instanceof Element)) return String(e);
    if (e.attributes.get('aria-hidden') === 'true') return '';
    return e.attributes.get('aria-label') || e.children.map(name).join('').trim();
  }
  const find = label => buttons().find(b => typeof label === 'string' ? name(b) === label : label.test(name(b)));
  function button(label) {
    const result = find(label);
    assert.ok(result, 'Missing ' + label + '. Visible buttons: ' + buttons().map(name).join(', ') + '. ' + boxes.status.textContent);
    return result;
  }
  async function click(label) {
    const b = button(label);
    assert.equal(b.disabled, false, name(b) + ' is disabled');
    assert.ok(b.handlers.has('click'));
    await b.emit('click');
  }
  function checks() { return boxes.screen.controls().filter(e => e.type === 'checkbox'); }
  function tick(box) {
    assert.ok(box && !box.disabled && !box.checked);
    box.checked = true;
    box.emit('input');
    box.emit('change');
  }
  function enter(value, type = 'text', index = 0) {
    const input = controls().filter(e => e.tagName === 'INPUT' && e.type === type)[index];
    assert.ok(input && !input.attributes.has('readonly'));
    input.value = value;
    input.emit('input');
  }
  return { ...boxes, find, button, click, checks, tick, enter };
}

test('Visit: a blank assessment cannot be saved or shared', async t => {
  const ui = await visit(t);
  await ui.click('Start questionnaire');
  await ui.click('Continue');
  assert.match(ui.status.textContent, /Please answer this question/);
  assert.ok(ui.status.textContent.includes(questions[0].text));
  await ui.click('Review');
  assert.match(ui.status.textContent, /Finish this section/);
  assert.ok(!ui.find('Save encrypted check'));
  await ui.click('Sharing');
  assert.ok(!ui.find('Choose answers to share'));
  assert.ok(!ui.find('Grant read access'));
});

test('Visit: manually complete all sections, including zero and No', async t => {
  const ui = await visit(t);
  await ui.click('Start questionnaire');
  const groups = sections(questions);
  for (const [i, group] of groups.entries()) {
    const fields = ui.screen.controls().filter(e => e.tagName === 'INPUT');
    for (const q of group.questions) {
      const options = fields.filter(e => e.name === q.id);
      assert.ok(options.length, q.text);
      if (q.type === 'number') {
        options[0].value = String(q.min);
        options[0].emit('input');
      } else {
        ui.tick(q.type === 'boolean' ? options.find(e => e.value === 'false') : options[0]);
      }
    }
    await ui.click(i < groups.length - 1 ? 'Continue' : 'Review answers');
  }
  assert.ok(ui.button('Save encrypted check'));
  assert.match(ui.screen.textContent, /0 hours/);
  assert.ok(ui.screen.textContent.includes(questions.find(q => q.type === 'boolean').text + 'No'));
});

test('Visit: save, select one answer, confirm access, inspect the file and revoke', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Choose answers to share');
  assert.equal(ui.checks().length, questions.length);
  assert.ok(ui.checks().every(e => !e.checked));
  await ui.click('Preview report');
  assert.match(ui.status.textContent, /Choose one or more answers/);
  assert.ok(!ui.find('Grant read access'));
  ui.tick(ui.checks()[0]);
  await ui.click('Preview report');
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Grant read access');
  assert.match(ui.status.textContent, /Confirm the test address/);
  await ui.click('Sharing');
  assert.ok(!ui.find('Revoke access'));
  await ui.click('Preview report');
  ui.tick(ui.checks()[0]);
  await ui.click('Grant read access');
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Revoke access');
  assert.ok(!ui.find('Revoke access'));
  assert.match(ui.screen.textContent, /The reader can no longer open the report/);
  assert.ok(!ui.screen.textContent.includes(questions[0].text));
});

// Exercise the actual setup and account prompts, intercepting all Google calls locally.
function mockGoogle(t) {
  const sim = createRehearsal(), prompts = [], writes = [];
  const prior = globalThis.google;
  t.after(() => { if (prior) globalThis.google = prior; else delete globalThis.google; });
  globalThis.google = { accounts: { oauth2: {
    initTokenClient(options) {
      prompts.push(options.scope);
      assert.ok([driveClientId, sim.driveClientId].includes(options.client_id));
      return sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
    },
  } } };
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const host = new URL(url).hostname;
    assert.ok(['sheets.googleapis.com', 'www.googleapis.com'].includes(host));
    if (init.method === 'POST') writes.push(host);
    return sim.driveEnv.fetch(url, init);
  });
  return { sim, prompts, writes };
}

test('Google setup accepts only the correct origin, with separate sign-in and service grants', async t => {
  const { sim, prompts, writes } = mockGoogle(t);
  const wrong = await visit(t, true, 'https://example.org');
  await wrong.click('History');
  wrong.enter(sim.driveClientId);
  await wrong.click('Sign in for Drive');
  assert.match(wrong.status.textContent, /available only/);
  assert.equal(prompts.length, 0);
  const ui = await visit(t, true);
  await ui.click('History');
  ui.enter(sim.driveClientId);
  await ui.click('Sign in for Drive');
  assert.equal(prompts[0], 'openid email profile');
  await ui.click('Connect Drive');
  assert.match(prompts[1], /drive\.appdata .*drive\.file$/);
  assert.equal(prompts.length, 2);
  assert.deepEqual(writes, []);
});

test('Configured client: save, recover in a clean tab without another write, grant one reader and revoke', async t => {
  const { sim, writes } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  const preset = first.screen.controls().find(e => e.tagName === 'INPUT').value;
  assert.match(preset, /^374618197906-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i);
  assert.equal(preset, driveClientId);
  await first.click('Sign in for Drive');
  await first.click('Connect Drive');
  const phrase = first.screen.controls().find(e => e.tagName === 'PRE').textContent;
  await first.click('Continue to save');
  assert.match(first.status.textContent, /confirm/);
  first.tick(first.checks()[0]);
  await first.click('Continue to save');
  assert.equal(writes.length, 0);
  await first.click('Save encrypted check');
  assert.ok(first.find('Choose answers to share'));
  assert.ok(writes.length > 0);
  const count = writes.length;
  await first.click('End session');
  await first.click('End and clear');
  assert.ok(!first.screen.textContent.includes(phrase));
  assert.ok(first.find('Fill with sample answers'));
  const second = await visit(t, true);
  await second.click('History');
  await second.click('Sign in for Drive');
  await second.click('Connect Drive');
  second.enter('0000-'.repeat(7) + '0000', 'password');
  await second.click('Unlock history');
  assert.match(second.status.textContent, /Could not unlock/);
  second.enter(phrase, 'password');
  await second.click('Unlock history');
  await second.click('Open check 1');
  assert.ok(questions.every(q => second.screen.textContent.includes(q.text)));
  assert.ok(!second.screen.textContent.includes(phrase));
  assert.equal(writes.length, count);
  await second.click('Choose answers to share');
  second.enter(sim.recipient, 'email');
  second.tick(second.checks()[0]);
  await second.click('Preview report');
  assert.ok(!second.screen.textContent.includes(phrase));
  assert.ok(!second.screen.textContent.includes(questions[1].text));
  second.tick(second.checks()[0]);
  await second.click('Grant read access');
  const link = second.screen.controls().find(e => e.tagName === 'INPUT' && e.attributes.has('readonly')).value;
  const id = new URL(link).pathname.split('/')[3];
  assert.ok(sim.readerCopy(id).includes(questions[0].text));
  assert.ok(!sim.readerCopy(id).includes(questions[1].text));
  await second.click('Copy report link');
  assert.match(second.status.textContent, /Select and copy/);
  await second.click('Revoke access');
  assert.equal(sim.readerCopy(id), null);
  assert.ok(!second.find('Copy report link'));
  await second.click('History');
  assert.ok(second.find('Open check 1'));
  assert.ok(!second.find('Open check 2'));
});

test('Advanced opens straight after sign-in and can inspect again without saving or repeating consent', async t => {
  const { prompts, writes } = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in for Drive');
  assert.deepEqual(prompts, ['openid email profile']);
  await ui.click('Connect and inspect');
  assert.match(ui.screen.textContent, /No spreadsheet found/);
  await ui.click('Refresh stored data');
  await ui.click('History');
  assert.match(ui.screen.textContent, /No checks saved/);
  await ui.click('Advanced');
  assert.match(ui.screen.textContent, /No saved rows/);
  assert.equal(prompts.length, 2);
  assert.deepEqual(writes, []);
});

test('Advanced can compare a locked row with its local previews after unlock and clears on exit', async t => {
  const { prompts, writes } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  await first.click('Sign in for Drive');
  await first.click('Connect Drive');
  const phrase = first.screen.controls().find(e => e.tagName === 'PRE').textContent;
  first.tick(first.checks()[0]);
  await first.click('Continue to save');
  await first.click('Save encrypted check');
  const count = writes.length;
  await first.click('Inspect stored cells');
  assert.match(first.screen.textContent, /Verified all 18/);
  assert.match(first.screen.textContent, /Preview CSV/);
  await first.click('End session');
  await first.click('End and clear');
  assert.doesNotMatch(first.screen.textContent, /enc2|Preview CSV|Verified all/);
  const next = await visit(t, true);
  await next.click('Sign in for Drive');
  await next.click('Connect and inspect');
  assert.match(next.screen.textContent, /18 encrypted/);
  assert.match(next.screen.textContent, /Open in Google Sheets/);
  assert.doesNotMatch(next.screen.textContent, /Preview CSV|Preview JSON/);
  assert.ok(!next.screen.textContent.includes(phrase));
  await next.click('Unlock saved checks');
  next.enter(phrase, 'password');
  await next.click('Unlock history');
  await next.click('Advanced');
  assert.match(next.screen.textContent, /Preview JSON/);
  assert.equal(prompts.length, 4);
  assert.equal(writes.length, count);
});
