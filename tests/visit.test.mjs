import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { liveOrigin } from '../site/js/visit-config.mjs';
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

test('Visit: save, select one answer, confirm access, confirm email, reply and revoke', async t => {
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
  assert.ok(!ui.find('Draft email with link'));
  assert.ok(!ui.find('Revoke access'));
  await ui.click('Preview report');
  ui.tick(ui.checks()[0]);
  await ui.click('Grant read access');
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Draft email with link');
  await ui.click('Review email');
  assert.match(ui.screen.textContent, /doctor@example\.org/);
  assert.match(ui.screen.textContent, /drive\.google\.com\/file\/d\//);
  assert.ok(!ui.screen.textContent.includes(questions[0].text));
  await ui.click('Send test email');
  assert.match(ui.status.textContent, /Confirm the recipient/);
  await ui.click('Messages');
  await ui.click('Check test inbox');
  assert.match(ui.screen.textContent, /No matching test messages/);
  await ui.click('Sharing');
  await ui.click('Draft email with link');
  await ui.click('Review email');
  ui.tick(ui.checks()[0]);
  await ui.click('Send test email');
  await ui.click('Check test inbox');
  await ui.click(/Shared report/);
  assert.match(ui.screen.textContent, /Simulated reply from a test doctor/);
  await ui.click('Reply');
  await ui.click('Review email');
  await ui.click('Send test email');
  assert.match(ui.status.textContent, /Confirm the recipient/);
  ui.tick(ui.checks()[0]);
  await ui.click('Send test email');
  assert.match(ui.screen.textContent, /same thread/);
  await ui.click('Sharing');
  await ui.click('Revoke access');
  assert.ok(!ui.find('Draft email with link'));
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
      return (options.client_id === sim.driveClientId ? sim.driveEnv : sim.mailEnv).gis.initTokenClient(options);
    },
  } } };
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const host = new URL(url).hostname;
    const adapter = ['gmail.googleapis.com', 'openidconnect.googleapis.com'].includes(host) ? sim.mailEnv : sim.driveEnv;
    if (init.method === 'POST') writes.push(host);
    return adapter.fetch(url, init);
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
  await ui.click('Google setup');
  ui.enter(sim.driveClientId);
  ui.enter(sim.mailClientId, 'text', 1);
  await ui.click('Set up Gmail');
  await ui.click('Sign in for Gmail');
  assert.deepEqual(prompts, ['openid email profile']);
  await ui.click('Invite to a blank check');
  ui.enter(sim.recipient, 'email');
  await ui.click('Review email');
  assert.ok(ui.screen.textContent.includes(liveOrigin + '/google/'));
  assert.equal(prompts.length, 1);
  assert.equal(writes.length, 0);
  ui.tick(ui.checks()[0]);
  await ui.click('Send test email');
  assert.match(prompts[1], /gmail\.send$/);
  assert.deepEqual(writes, ['gmail.googleapis.com']);
  await ui.click('Check test inbox');
  assert.match(prompts[2], /gmail\.readonly$/);
  assert.ok(ui.find(/Invitation/));
  await ui.click('History');
  await ui.click('Sign in for Drive');
  assert.equal(prompts[3], 'openid email profile');
  await ui.click('Connect Drive');
  assert.match(prompts[4], /drive\.appdata .*drive\.file$/);
  assert.deepEqual(writes, ['gmail.googleapis.com']);
});

test('Google test screens require recovery acknowledgement, then restore in a clean tab without another write', async t => {
  const { sim, writes } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  const preset = first.screen.controls().find(e => e.tagName === 'INPUT').value;
  assert.match(preset, /^374618197906-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i);
  first.enter(sim.driveClientId);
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
  second.enter(sim.driveClientId);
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
});
