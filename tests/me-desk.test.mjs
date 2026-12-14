import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON } from './helpers.mjs';
import { meDesk, changeText, readingsFor } from '../site/js/me-desk.mjs';

const map = readJSON('site/api/latest/data/body-map.json');

// A small DOM, enough for the Digital Me desk to build, paint and take clicks; it tracks which element has focus.
class El {
  children = []; attributes = new Map(); handlers = new Map(); value = ''; hidden = false; disabled = false;
  constructor(tag) { this.tagName = tag; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); if (k === 'disabled') this.disabled = true; }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  set textContent(v) { this.children = [String(v)]; }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
  addEventListener(t, fn) { this.handlers.set(t, fn); }
  click() { if (!this.disabled) this.handlers.get('click')?.({ target: this }); }
  focus() { doc.active = this; }
  get style() { return { setProperty() {} }; }
  all() { return [this, ...this.children.flatMap(c => c instanceof El ? c.all() : [])]; }
}
const doc = { createElement: t => new El(t), createElementNS: (_, t) => new El(t), active: null };
const h = (tag, attrs = {}, ...children) => {
  const el = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (value != null && value !== false) el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
  return el;
};

function desk(saved = []) {
  let pains = [];
  const body = { map, get pains() { return pains; }, setPains(p) { pains = p; } };
  const state = { area: 'right_knee', kind: 'pain', view: 'Front', log: [], samples: true };
  const root = meDesk(doc, h, { body, state, saved, live: false, load: null, next: h('button', {}, 'Start check') });
  const button = name => root.all().find(e => e.tagName === 'button' &&
    (e.getAttribute('aria-label') === name || e.textContent === name));
  const story = () => root.all().find(e => e.getAttribute('class') === 'me-story');
  return { root, button, story, state, body };
}
const pressed = el => el?.getAttribute('aria-pressed') === 'true';

test('R10-01: Record in this tab moves focus to the logged reading instead of dropping it', () => {
  const { button, story } = desk();
  button('7 out of 10').click();
  const record = button('Record in this tab');
  record.focus();
  record.click();
  assert.equal(record.disabled, true);
  assert.notEqual(doc.active, record);
  assert.ok(story().children.includes(doc.active));
  assert.ok(pressed(doc.active));
  assert.match(doc.active.getAttribute('aria-label'), /^Tab .* 7 of 10$/);
});

test('R10-01: Clear rating and Return to now leave focus on the reading now selected', () => {
  const { button, story } = desk();
  button('4 out of 10').click();
  const clear = button('Clear rating');
  clear.focus();
  clear.click();
  assert.equal(clear.disabled, true);
  assert.equal(doc.active.getAttribute('aria-label'), 'Now unrated');
  // An earlier sample point, then Return to now (which hides itself).
  story().children[0].click();
  const back = button('Return to now');
  assert.equal(back.hidden, false);
  back.focus();
  back.click();
  assert.equal(back.hidden, true);
  assert.ok(story().children.includes(doc.active));
  assert.equal(doc.active.getAttribute('aria-label'), 'Now unrated');
});

test('R10-02: the 0 to 10 buttons sit in a group named for the area and symptom they rate', () => {
  const { root, button, state } = desk();
  const group = root.all().find(e => e.getAttribute('role') === 'group');
  assert.equal(group.getAttribute('class'), 'me-scale');
  assert.equal(group.children.length, 11);
  assert.equal(group.getAttribute('aria-label'), 'Right knee, pain, 0 to 10');
  button('Stiffness').click();
  assert.equal(state.kind, 'stiff');
  assert.equal(group.getAttribute('aria-label'), 'Right knee, stiffness, 0 to 10');
});

// Seven readings: four samples, two tab readings and Now, so the strip under Over time has two pages.
function seven() {
  const d = desk();
  d.button('7 out of 10').click(); d.button('Record in this tab').click();
  d.button('3 out of 10').click(); d.button('Record in this tab').click();
  d.button('2 out of 10').click();
  return d;
}

test('R11-01: paging to the first or last readings moves focus to the other arrow, not the page', () => {
  const { root, button, story } = seven();
  const older = button('Older readings'), newer = button('Newer readings');
  const range = root.all().find(e => e.getAttribute('aria-live') === 'polite');
  assert.equal(range.textContent, '3–7 of 7');
  assert.equal(newer.disabled, true);
  older.focus();
  older.click();
  assert.equal(doc.active, older, 'still a page to go: focus stays on the arrow pressed');
  assert.equal(range.textContent, '2–6 of 7');
  older.click();
  assert.equal(older.disabled, true);
  assert.equal(doc.active, newer);
  assert.equal(range.textContent, '1–5 of 7');
  assert.match(story().children[0].getAttribute('aria-label'), /^Sample /);
  newer.click();
  newer.click();
  assert.equal(newer.disabled, true);
  assert.equal(doc.active, older);
  assert.equal(range.textContent, '3–7 of 7');
});

test('R10-06: the change from a tab reading gives hours and minutes, like its caption', () => {
  const at = new Date(2026, 11, 13, 15, 12, 46).toISOString();
  assert.equal(changeText([{ at, source: 'Tab', level: 7 }], 3), '4 points lower than 7/10 at 15:12.');
  assert.equal(changeText([{ at, source: 'Tab', level: 7 }], 7), 'Unchanged since 15:12 (7/10).');
  assert.equal(changeText([{ at, source: 'Tab', level: 7 }], null), 'Last reported 7/10 at 15:12.');
});

test('R11-02: fictional samples are named by day only; a tab reading keeps its time to the second', () => {
  const { story } = seven();
  const names = story().children.map(b => b.getAttribute('aria-label'));
  assert.ok(names.some(n => /^Sample \d{1,2} \w{3} \d+ of 10$/.test(n)), names.join(' | '));
  assert.ok(names.some(n => /^Tab \d{1,2} \w{3} \d\d:\d\d:\d\d 3 of 10$/.test(n)), names.join(' | '));
});

test('The saved shortcut keeps zero, skips gaps, ignores other kinds and keeps the editable draft separate', () => {
  const visit=(day, pains) => ({ at:'2026-11-'+day+'T12:00:00Z', source:'Visit', pains });
  const { root, button }=desk([visit(17,[{area:'knees',kind:'pain',level:0}]),
    visit(18,[{area:'knees',kind:'stiff',level:7}]),visit(19,[])]);
  const shortcut=root.all().find(el=>el.getAttribute('class')==='me-prior');
  assert.match(shortcut.textContent,/Last saved · 0\/10 · 17 Nov 2026/);
  button('3 out of 10').click();
  shortcut.click();
  assert.match(root.textContent,/Right knee · Pain · 0\/10/);
  assert.equal(button('Return to now'),doc.active);
  button('Return to now').click();
  assert.match(root.textContent,/Right knee · Pain · 3\/10/);
  button('Stiffness').click();
  assert.match(shortcut.textContent,/Last saved · 7\/10/);
  button('Weakness').click();
  assert.equal(shortcut.hidden,true);
});

// The portrait's marks: each <g data-part> with its first circle's centre.
const marks = root => root.all().filter(e => e.getAttribute('data-part'))
  .map(g => ({ g, id: g.getAttribute('data-part'), x: Number(g.children[0]?.getAttribute('cx')) }));

test('Left and right (B5): each knee on the portrait selects its own side; the right knee alone takes the rating', () => {
  const { root, button, state, body } = desk();
  const front = marks(root);
  for (const part of ['shoulder', 'arm', 'elbow', 'wrist_hand', 'hip', 'knee', 'ankle_foot']) {
    const r = front.filter(m => m.id === 'right_' + part), l = front.filter(m => m.id === 'left_' + part);
    assert.equal(r.length, 1, part);
    assert.equal(l.length, 1, part);
    // Front: the person faces the viewer, so their right side is on the viewer's left.
    assert.ok(r[0].x < 150 && l[0].x > 150, part);
  }
  assert.ok(!front.some(m => ['knees', 'hips', 'arms'].includes(m.id)));
  front.find(m => m.id === 'left_knee').g.click();
  assert.equal(state.area, 'left_knee');
  marks(root).find(m => m.id === 'right_knee').g.click();
  assert.equal(state.area, 'right_knee');
  button('7 out of 10').click();
  assert.deepEqual(body.pains, [{ area: 'right_knee', kind: 'pain', level: 7 }]);
  assert.ok(root.all().some(e => e.getAttribute('class') === 'me-caption' && e.textContent === 'The colours show your own ratings.'));
  assert.ok(!root.all().some(e => /Either knee/.test(e.textContent ?? '')));
  // The area list names both sides.
  const options = root.all().filter(e => e.tagName === 'option').map(o => o.textContent);
  assert.ok(options.includes('Left knee') && options.includes('Right knee') && !options.includes('Knees'));
  // Back: seen from behind, the person's right side is on the viewer's right.
  button('Back').click();
  const back = marks(root);
  assert.ok(back.find(m => m.id === 'right_knee').x > 150 && back.find(m => m.id === 'left_knee').x < 150);
});

test('Left and right (B5): a saved check from before the split, rated on "knees", reads for each knee in Over time', () => {
  const at = '2026-12-01T10:00:00.000Z';
  const saved = [{ at, source: 'Visit', pains: [{ area: 'knees', kind: 'pain', level: 5 }] }];
  assert.deepEqual(readingsFor(saved, { area: 'left_knee', kind: 'pain' }, map).map(r => r.level), [5]);
  assert.deepEqual(readingsFor(saved, { area: 'right_knee', kind: 'pain' }, map).map(r => r.level), [5]);
  assert.deepEqual(readingsFor(saved, { area: 'right_knee', kind: 'stiff' }, map).map(r => r.level), [undefined]);
  assert.deepEqual(readingsFor(saved, { area: 'left_hip', kind: 'pain' }, map).map(r => r.level), [undefined]);
  // A side's own entry wins over the older pair entry in the same check.
  const both = [{ at, source: 'Visit', pains: [{ area: 'knees', kind: 'pain', level: 5 }, { area: 'right_knee', kind: 'pain', level: 8 }] }];
  assert.deepEqual(readingsFor(both, { area: 'right_knee', kind: 'pain' }, map).map(r => r.level), [8]);
  const { root, state } = desk(saved);
  state.samples = false;
  marks(root).find(m => m.id === 'left_knee').g.click();
  assert.ok(root.all().some(e => e.getAttribute('class') === 'me-change' && /Last reported 5\/10 on/.test(e.textContent)));
});
