import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { mountVisit } from '../site/js/visit.mjs';
import { samplePanel } from '../site/js/sample-panel.mjs';
import { profileAnswers } from '../site/js/sample-profiles.mjs';

// The test data panel in the rehearsal, with the real stores and the in-memory Google rehearsal.
// A small DOM that models controls and events only, like tests/visit.test.mjs.
class Element {
  children = [];
  attributes = new Map();
  handlers = new Map();
  value = '';
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  setAttribute(key, value) {
    this.attributes.set(key, String(value));
    if (['type', 'value', 'name'].includes(key)) this[key] = String(value);
    if (['hidden', 'inert'].includes(key)) this[key] = true;
  }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(String(value)); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  focus() {}
  addEventListener(type, fn) { this.handlers.set(type, fn); }
  emit(type) { return this.handlers.get(type)?.({ target: this, currentTarget: this }); }
  all() {
    if (this.hidden || this.inert) return [];
    return [this, ...this.children.flatMap(child => child instanceof Element ? child.all() : [])];
  }
}

async function rehearsal(t) {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  await mountVisit({ location: { origin: 'http://127.0.0.1' }, getElementById: id => boxes[id], createElement: tag => new Element(tag) }, questions);
  const all = () => Object.values(boxes).flatMap(box => box.all());
  const named = name => all().find(e => e.name === name);
  const label = e => e instanceof Element ? e.children.map(label).join('') : String(e);
  async function click(text) {
    const b = all().find(e => e.tagName === 'BUTTON' && label(e) === text);
    assert.ok(b, 'Missing ' + text);
    await b.emit('click');
  }
  function set(values) { for (const [name, value] of Object.entries(values)) named(name).value = String(value); }
  return { ...boxes, all, named, click, set, label };
}

test('Sample panel: fill profile 1, back-dated three months, and save it with that date', async t => {
  const ui = await rehearsal(t);
  assert.match(ui.screen.textContent, /Test data: sample profiles and past dates/);
  assert.match(ui.screen.textContent, /Fictional test data only/);
  ui.set({ profile: 1, when: 'months', ago: 3 });
  const before = new Date();
  await ui.click('Fill with this profile');
  assert.match(ui.status.textContent, /^Sample profile 1 of 7: very poor habits\. Saving dates this check /);
  await ui.click('Save encrypted check');
  const saved = ui.screen.textContent.match(/Saved · (\d{2})\/(\d{2})\/(\d{4})/);
  assert.ok(saved, ui.screen.textContent.slice(0, 200));
  const expected = new Date(before);
  expected.setMonth(expected.getMonth() - 3);
  // Allow for a month end clamping the day; the month and year are exact.
  assert.equal(Number(saved[2]), expected.getMonth() + 1);
  assert.equal(Number(saved[3]), expected.getFullYear());
  const smoking = questions.find(q => q.id === 'smoking').text;
  assert.ok(ui.screen.textContent.includes(smoking + 'Yes'));
});

test('Sample panel: profile 7 without a date saves now; the plain sample button still works', async t => {
  const ui = await rehearsal(t);
  ui.set({ profile: 7 });
  await ui.click('Fill with this profile');
  assert.match(ui.status.textContent, /excellent habits\. Saving dates this check now\./);
  const sleep = questions.find(q => q.id === 'sleep_hours').text;
  assert.ok(ui.screen.textContent.includes(sleep + profileAnswers(questions, 7).sleep_hours));
  await ui.click('Save encrypted check');
  assert.ok(ui.screen.textContent.includes('Saved · ' + new Date().toLocaleDateString('en-GB')));
  const fresh = await rehearsal(t);
  await fresh.click('Fill with sample answers');
  await fresh.click('Save encrypted check');
  assert.match(fresh.screen.textContent, /Your saved check/);
});

test('Sample panel: generate six monthly checks from profile 2 to 6 into History', async t => {
  const ui = await rehearsal(t);
  ui.set({ profile: 4 });
  ui.named('count').value = '6';
  const [from, to] = ui.all().filter(e => e.name === 'profile').slice(1);
  from.value = '2';
  to.value = '6';
  ui.set({ every: 1, spacing: 'months' });
  await ui.click('Generate series');
  assert.match(ui.screen.textContent, /Your checks/);
  const opens = ui.all().filter(e => e.tagName === 'BUTTON' && /^Open check \d+$/.test(ui.label(e)));
  assert.equal(opens.length, 6);
  await ui.click('Open check 1');
  assert.ok(ui.screen.textContent.includes(questions.find(q => q.id === 'smoking').text + 'Yes'));
  const saved = ui.screen.textContent.match(/Saved · (\d{2})\/(\d{2})\/(\d{4})/);
  const expected = new Date();
  expected.setMonth(expected.getMonth() - 5);
  assert.equal(Number(saved[2]), expected.getMonth() + 1);
});

test('Sample panel: in Google mode only the profile is offered, never past dates or a series', () => {
  const h = (tag, attrs = {}, ...children) => {
    const el = new Element(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
    el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
    return el;
  };
  const button = label => h('button', {}, label);
  const panel = samplePanel({ h, button, rehearsal: false, fill() {}, series() {} });
  const names = panel.all().map(e => e.name).filter(Boolean);
  assert.deepEqual(names, ['profile']);
  assert.match(panel.textContent, /available in the offline rehearsal only/);
  assert.ok(!panel.textContent.includes('Generate series'));
});
