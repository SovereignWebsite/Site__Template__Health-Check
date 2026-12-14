// The History dashboard draws only readable numbers: a locked (encrypted) or missing answer never becomes NaN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dashboard, samples, checkSummary, cellSummary } from '../site/js/dashboard.mjs';
import { isEncrypted } from '../site/api/latest/crypto.mjs';

class Node {
  constructor(tag) { this.tag = tag; this.attributes = new Map(); this.children = []; this.text = ''; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  addEventListener(type, fn) { this['on' + type] = fn; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(v) { this.text = String(v); }
  get textContent() { return this.text + this.children.map(c => c instanceof Node ? c.textContent : String(c)).join(''); }
  all() { return [this, ...this.children.flatMap(c => c instanceof Node ? c.all() : [])]; }
}
const doc = { createElement: tag => new Node(tag), createElementNS: (ns, tag) => new Node(tag) };
const h = (tag, attrs = {}, ...children) => {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
  return el;
};
const noNaN = panel => {
  for (const node of panel.all()) {
    for (const [k, v] of node.attributes) assert.doesNotMatch(v, /NaN|undefined|Infinity/, node.tag + ' ' + k);
    assert.doesNotMatch(node.text, /NaN|undefined/, node.tag);
  }
};

test('Dashboard: locked or missing answers are left out of the chart and marked, never NaN', () => {
  const rows = samples.slice(-4).map((row, i) => ({ ...row, answers: { ...row.answers } }));
  rows[1].answers.sleep_hours = 'enc2:AAAAAAAAAAAAAAAA:AAAA'; // still encrypted
  delete rows[2].answers.sleep_hours;                          // missing
  rows[3].answers.energy = undefined;                          // the latest is locked
  const panel = dashboard(doc, h, rows);
  noNaN(panel);
  const circles = panel.all().filter(n => n.tag === 'circle');
  assert.equal(circles.length, 2, 'two readable sleep values');
  assert.match(panel.textContent, /Locked/);
  for (const button of panel.all().filter(n => n.tag === 'button')) {
    button.onclick();
    noNaN(panel);
  }
  // Energy: the last value is locked, three readable points remain.
  assert.equal(panel.all().filter(n => n.tag === 'circle').length, 3);
});

test('Dashboard: a metric with no readable value shows a note instead of a chart', () => {
  const rows = samples.slice(-2).map(row => ({ ...row, answers: { ...row.answers, sleep_hours: 'enc2:x:y' } }));
  const panel = dashboard(doc, h, rows);
  noNaN(panel);
  assert.equal(panel.all().filter(n => n.tag === 'svg').length, 0);
  assert.match(panel.textContent, /No readable values/);
});

// Round 1, R1-11: on a wide screen Tab went down to the hero's actions and back up to the example card beside them.
test('heroOrder puts the example card before the actions on wide screens and after them on narrow ones', async () => {
  const { heroOrder } = await import('../site/js/dashboard.mjs');
  const order = ['intro', 'next'];
  const node = name => ({ name,
    before(el) { order.splice(order.indexOf(el.name), 1); order.splice(order.indexOf(name), 0, el.name); },
    after(el) { order.splice(order.indexOf(el.name), 1); order.splice(order.indexOf(name) + 1, 0, el.name); } });
  const card = node('card'), next = node('next');
  order.push('card');
  let listener;
  const query = { matches: true, addEventListener: (type, fn) => { assert.equal(type, 'change'); listener = fn; } };
  heroOrder({ matchMedia: q => (assert.equal(q, '(min-width: 60.01rem)'), query) }, card, next);
  assert.deepEqual(order, ['intro', 'card', 'next']);
  query.matches = false; listener();
  assert.deepEqual(order, ['intro', 'next', 'card']);
  heroOrder(undefined, card, next); // No window (tests, older browsers): the page order stays.
  assert.deepEqual(order, ['intro', 'next', 'card']);
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div class="hero split">\s*<div class="intro">[\s\S]*?<\/div>\s*<div class="intro hero-next">[\s\S]*?<section class="trends" id="example-results"/);
  const css = readFileSync(new URL('../site/assets/home.css', import.meta.url), 'utf8');
  assert.match(css, /@media\(min-width:60\.01rem\) \{\n \.hero\.split \{ grid-template-areas:"intro card" "next card"/);
});

test('R2-04: on a phone the masthead is not reordered, so Tab goes brand, links, credit as on screen', () => {
  const css = readFileSync(new URL('../site/assets/home.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.mast nav \{[^}]*order:/);
  for (const page of ['index.html', 'visit/index.html', 'google/index.html', 'changes/index.html', 'designs/index.html']) {
    const html = readFileSync(new URL('../site/' + page, import.meta.url), 'utf8');
    assert.match(html, /<header class="mast">[\s\S]*?<nav [^>]*>[\s\S]*?<\/nav>\s*<div id="hc-credit"/, page);
  }
});

test('R3-03: in forced colours a pressed toggle and the Sign in with Google link keep a visible shape', () => {
  const visit = readFileSync(new URL('../site/assets/visit.css', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../site/assets/home.css', import.meta.url), 'utf8');
  const block = (css, marker) => { const at = css.lastIndexOf('@media (forced-colors: active)', css.indexOf(marker)); assert.ok(at >= 0 && css.indexOf(marker) > at, marker); return css.slice(at, css.indexOf('}', css.indexOf(marker)) + 1); };
  assert.match(block(visit, 'body :is(.metrics, .adaptive) button[aria-pressed=true]'), /button\[aria-pressed=true\],\s*body :is\(\.metrics, \.adaptive\) button\[aria-pressed=true\] \{ border: 3px solid Highlight; text-decoration: underline \}/);
  assert.match(block(home, '.google-login { border:2px solid ButtonText }'), /@media \(forced-colors: active\) \{ \.google-login \{ border:2px solid ButtonText \}/);
});

test('R3-10: the Activity tile says days a week, as its question does; the chart and the change keep "days"', () => {
  const panel = dashboard(doc, h, samples, true, { deltas: true });
  const tiles = panel.all().filter(n => n.tag === 'button').map(b => b.textContent);
  assert.ok(tiles[1].startsWith('Activity4 days a week'), tiles[1]);
  assert.ok(tiles[0].startsWith('Sleep8 h') && tiles[2].startsWith('Energy4 / 5'), tiles.join(' | '));
  assert.match(tiles[1], /\+2 days since/);
});

test('R6-03: a tile\'s unit is one box after a plain space, so a narrow tile never splits "days a / week"', () => {
  const panel = dashboard(doc, h, samples, true, { deltas: true });
  const strongs = panel.all().filter(n => n.tag === 'button').map(b => b.children.find(c => c instanceof Node && c.tag === 'strong'));
  for (const [strong, unit] of strongs.map((s, i) => [s, ['h', 'days a week', '/ 5'][i]])) {
    const [value, space, small] = strong.children;
    assert.match(String(value), /^\d+(\.\d)?$/);
    assert.equal(space, ' ', 'the break before the unit is outside it');
    assert.equal(small.tag, 'small');
    assert.equal(small.textContent, unit);
  }
  const css = readFileSync(new URL('../site/assets/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.metrics small \{[^}]*display:inline-block/);
});

test('R5-05: a History row summary uses the answers as read, marks locked and missing values and changes nothing', () => {
  const answers = { sleep_hours: 7.5, exercise_days: 5, energy: 4, mood: 3 };
  const copy = structuredClone(answers);
  assert.equal(checkSummary(answers), 'Sleep 7.5 h · Activity 5 days a week · Energy 4/5');
  assert.deepEqual(answers, copy, 'the answers are not changed');
  assert.equal(checkSummary({ sleep_hours: 0, exercise_days: 1, energy: 1 }), 'Sleep 0 h · Activity 1 day a week · Energy 1/5');
  assert.equal(checkSummary({ sleep_hours: null, exercise_days: 3, energy: null }, ['sleep_hours']),
    'Sleep locked · Activity 3 days a week · Energy not answered');
  assert.equal(checkSummary({ sleep_hours: 'enc2:abc', exercise_days: undefined }), 'Sleep not answered · Activity not answered · Energy not answered');
  assert.equal(checkSummary(), 'Sleep not answered · Activity not answered · Energy not answered');
  // From a stored row before migration: clear cells as numbers, ciphertext locked, empty not answered.
  const headers = ['response_id', 'saved_at', 'label', 'sleep_hours', 'exercise_days', 'energy'];
  const cells = ['r1', '2026-12-13T06:14:00.000Z', '', '6.5', 'enc2:x.y.z', ''];
  const stored = [...cells];
  assert.equal(cellSummary(headers, cells, isEncrypted), 'Sleep 6.5 h · Activity locked · Energy not answered');
  assert.deepEqual(cells, stored, 'the stored cells are not changed');
  assert.equal(cellSummary(['response_id'], ['r1'], isEncrypted), 'Sleep not answered · Activity not answered · Energy not answered');
});

test('Dashboard: the timeline\'s entry points show in the chart of the answer they changed, labelled Entry', async () => {
  const { timeline } = await import('../site/api/latest/entry-log.mjs');
  const checks = samples.slice(-3).map((row, i) => ({ ...row, id: 'c' + i }));
  // Energy changed on a day between the last two checks, outside any session: its own point.
  const tuesday = new Date(Date.parse(checks[1].savedAt) + 2 * 864e5).toISOString();
  const entries = [{ id: 'e1', savedAt: tuesday, kind: 'answer', target: 'energy', symptom: null, value: 2, previous: 4, source: 'edit', checkId: null }];
  const panel = dashboard(doc, h, timeline(entries, checks), false, { deltas: true });
  noNaN(panel);
  // Sleep: the three checks only.
  assert.equal(panel.all().filter(n => n.tag === 'circle').length, 3);
  assert.match(panel.textContent, /3 checks/);
  assert.doesNotMatch(panel.textContent, /Entry/);
  panel.all().filter(n => n.tag === 'button')[2].onclick();
  assert.equal(panel.all().filter(n => n.tag === 'circle').length, 4);
  assert.match(panel.textContent, /3 checks, 1 entry/);
  assert.equal(panel.all().filter(n => n.attributes.get('class') === 'point-kind').length, 1);
  assert.equal(panel.all().filter(n => n.tag === 'circle' && n.attributes.get('fill') !== '#fff').length, 1);
});

// T-18 point 5: the chart draws the latest eight points; with nine checks it said "8 checks". It names the window.
test('T-18: the chart count names its window, Latest 8 of 9 checks, and says 8 checks only when all are shown', () => {
  const nine = [...samples, { savedAt: new Date(Date.UTC(2026, 11, 14)).toISOString(), answers: { sleep_hours: 7, exercise_days: 3, energy: 3 } }];
  const title = panel => panel.all().find(n => n.attributes.get('class') === 'chart-title');
  assert.equal(title(dashboard(doc, h, nine)).children[1].textContent, 'Latest 8 of 9 checks');
  assert.equal(title(dashboard(doc, h, samples)).children[1].textContent, '8 checks');
  assert.equal(title(dashboard(doc, h, samples.slice(-3))).children[1].textContent, '3 checks');
});
