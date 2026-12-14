import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { mountVisit } from '../site/js/visit.mjs';
import { samplePanel } from '../site/js/sample-panel.mjs';
import { profileAnswers } from '../site/js/sample-profiles.mjs';
import { byVisitDate } from '../site/js/visit-model.mjs';
import { checkDate } from '../site/api/latest/results.mjs';

// Dates on screen read "13 Sept 2026, 04:23" (checkDate, R3-02); read day, month (1 to 12) and year back.
const MONTHS = Array.from({ length: 12 }, (_, m) => checkDate(new Date(2026, m, 15, 12).toISOString()).split(' ')[1]);
const DATE = '(\\d{1,2}) (' + MONTHS.join('|') + ') (\\d{4})(?:,| at) \\d{2}:\\d{2}';
const savedOn = text => { const m = text.match(new RegExp('Saved · ' + DATE)); return m && [m[0], m[1], String(MONTHS.indexOf(m[2]) + 1), m[3]]; };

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
  remove() {}
  addEventListener(type, fn) { this.handlers.set(type, fn); }
  emit(type) { return this.handlers.get(type)?.({ target: this, currentTarget: this }); }
  all() {
    if (this.hidden || this.inert) return [];
    return [this, ...this.children.flatMap(child => child instanceof Element ? child.all() : [])];
  }
}

async function rehearsal(t, { digitalMe = false } = {}) {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  const doc = { location: { origin: 'http://127.0.0.1' }, getElementById: id => boxes[id], createElement: tag => new Element(tag) };
  // Digital Me opens its sandboxed frame at once; the frame host listens for pagehide on the window.
  if (digitalMe) Object.assign(doc, { body: { dataset: { mode: 'rehearsal' } }, location: { origin: 'http://127.0.0.1', protocol: 'http:', search: '' },
    defaultView: { addEventListener() {}, removeEventListener() {} } });
  await mountVisit(doc, questions);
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
  const saved = savedOn(ui.screen.textContent);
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
  assert.match(ui.screen.textContent, new RegExp(sleep.replace(/[?.()]/g, '\\$&') + 'In this draft[^]{0,60}?' + profileAnswers(questions, 7).sleep_hours + ' hours'));
  await ui.click('Save encrypted check');
  assert.ok(ui.screen.textContent.includes('Saved · ' + checkDate(new Date().toISOString()).split(/,| at/)[0]));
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
  const saved = savedOn(ui.screen.textContent);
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

// Follow-up from 248fa64: History and Digital Me list visits by the visit's date, not the order they were saved.
test('History and Digital Me: back-dated checks appear in date order, not save order', async t => {
  const ui = await rehearsal(t, { digitalMe: true });
  const save = async (profile, when, ago) => {
    if (!ui.named('ago')) { await ui.click('All checks'); await ui.click('New check'); }
    ui.set({ profile, when, ago });
    await ui.click('Fill with this profile');
    await ui.click('Save encrypted check');
  };
  await save(7, 'weeks', 0);   // today, saved first
  await save(1, 'months', 3);  // three months ago, saved second
  await save(4, 'weeks', 2);   // two weeks ago, saved last
  await ui.click('All checks');
  const dates = [...ui.screen.textContent.matchAll(new RegExp(DATE + 'Sleep [^·]+ · Activity [^·]+ · Energy [^·]+?Open check (\\d)', 'g'))]
    .map(([, d, m, y, n]) => ({ at: Date.UTC(y, MONTHS.indexOf(m), d), n: Number(n) }));
  assert.deepEqual(dates.map(x => x.n), [3, 2, 1], 'newest first, numbered by date');
  assert.ok(dates[0].at > dates[1].at && dates[1].at > dates[2].at, 'listed newest first');
  await ui.click('Open check 1');
  assert.ok(ui.screen.textContent.includes(questions.find(q => q.id === 'smoking').text + 'Yes'), 'check 1 is the oldest (profile 1)');
  await ui.click('All checks');
  await ui.click('Digital Me');                // opens the viewer with every visit and question
  await ui.click('Change selection');          // the picker lists the visits; this also closes the frame
  const labels = ui.all().filter(e => e.tagName === 'SPAN' && /^Check \d/.test(ui.label(e))).map(e => ui.label(e));
  assert.equal(labels.length, 3);
  const times = labels.map(l => { const [, d, m, y] = l.split(' · ')[1].match(new RegExp(DATE)); return Date.UTC(y, MONTHS.indexOf(m), d); });
  assert.deepEqual(labels.map(l => l.split(' · ')[0]), ['Check 1', 'Check 2', 'Check 3']);
  assert.ok(times[0] < times[1] && times[1] < times[2], 'Digital Me lists visits oldest first');
});

test('byVisitDate: oldest first, equal dates keep save order, input unchanged', () => {
  const rows = [
    { id: 'a', savedAt: '2026-12-13T09:00:00.000Z' },
    { id: 'b', savedAt: '2026-09-13T09:00:00.000Z' },
    { id: 'c', savedAt: '2026-11-29T09:00:00.000Z' },
    { id: 'd', savedAt: '2026-09-13T09:00:00.000Z' },
  ];
  assert.deepEqual(byVisitDate(rows).map(r => r.id), ['b', 'd', 'c', 'a']);
  assert.deepEqual(rows.map(r => r.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(byVisitDate([]), []);
});
