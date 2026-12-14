import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON } from './helpers.mjs';
import { meDesk, changeText } from '../site/js/me-desk.mjs';

const map = readJSON('site/data/body-map.json');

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
  const state = { area: 'knees', kind: 'pain', view: 'Front', log: [], samples: true };
  const root = meDesk(doc, h, { body, state, saved, live: false, load: null, next: h('button', {}, 'Start check') });
  const button = name => root.all().find(e => e.tagName === 'button' &&
    (e.getAttribute('aria-label') === name || e.textContent === name));
  const story = () => root.all().find(e => e.getAttribute('class') === 'me-story');
  return { root, button, story, state };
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
  assert.equal(group.getAttribute('aria-label'), 'Knees, pain, 0 to 10');
  button('Stiffness').click();
  assert.equal(state.kind, 'stiff');
  assert.equal(group.getAttribute('aria-label'), 'Knees, stiffness, 0 to 10');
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
  assert.match(root.textContent,/Knees · Pain · 0\/10/);
  assert.equal(button('Return to now'),doc.active);
  button('Return to now').click();
  assert.match(root.textContent,/Knees · Pain · 3\/10/);
  button('Stiffness').click();
  assert.match(shortcut.textContent,/Last saved · 7\/10/);
  button('Weakness').click();
  assert.equal(shortcut.hidden,true);
});
