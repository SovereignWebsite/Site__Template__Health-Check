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

// As the visit does (B14): each rating is saved as an entry at once, and the last one can be undone (a new entry).
// latest: as the visit's folded().pains, the latest value of each area (one per area, B18; a cleared one is gone).
function desk(saved = [], { withLatest = true, live = false } = {}) {
  let pains = [], last = null;
  const log = [];
  const put = (area, level, before) => log.push({ at: new Date(Date.now() + log.length).toISOString(), area, level, before });
  const body = { map, get pains() { return pains; }, setPains(p) {
    const was = pains;
    pains = p;
    if (body.undoing) return;
    for (const e of p) { const b = was.find(x => x.area === e.area); if (b?.level !== e.level) { put(e.area, e.level); last = { e, was }; } }
    for (const b of was) if (!p.some(x => x.area === b.area)) { put(b.area, null); last = null; }
  } };
  const entries = () => log.filter(e => e.level != null).map(e => ({ at: e.at, source: 'Entry', pains: [{ area: e.area, level: e.level }] }));
  const undo = { label: () => last && 'back to before', run() {
    body.undoing = true; pains = last.was; body.undoing = false; put(last.e.area, null); last = null;
  } };
  const state = { area: 'right_knee', view: 'Front', samples: true };
  const latest = () => {
    const last = new Map();
    for (const v of saved) for (const p of v.pains || []) last.set(p.area, { ...p, at: v.at });
    for (const e of log) last.set(e.area, { area: e.area, level: e.level, at: e.at });
    return [...last.values()].filter(p => p.level != null);
  };
  const root = meDesk(doc, h, { body, state, saved, live, load: null, next: h('button', {}, 'Add information'), entries, undo,
    ...(withLatest ? { latest } : {}) });
  // A number is named with its band ("7 out of 10, pain", B18): found here by its number.
  const button = name => root.all().find(e => e.tagName === 'button' &&
    (e.getAttribute('aria-label') === name || e.getAttribute('aria-label')?.startsWith(name + ', ') || e.textContent === name));
  const story = () => root.all().find(e => e.getAttribute('class') === 'me-story');
  return { root, button, story, state, body, log };
}
const pressed = el => el?.getAttribute('aria-pressed') === 'true';

test('B14: a rating is saved as an entry at once, with no Record button; Undo puts the value before back as a new entry', () => {
  const { root, button, story, log } = desk();
  assert.equal(button('Record in this tab'), undefined, 'Record in this tab is gone');
  const undo = button('Undo');
  assert.equal(undo.hidden, true, 'nothing to undo yet');
  button('7 out of 10').click();
  assert.equal(log.length, 1);
  assert.match(root.textContent, /Latest7 \/ 10saved in this tab/, 'T-18: the current rating is the Latest, saved in this tab');
  assert.doesNotMatch(root.textContent, /Saved entry/);
  const last = story().children.at(-1);
  assert.match(last.getAttribute('aria-label'), /^Entry .* 7 of 10$/);
  assert.ok(pressed(last));
  assert.equal(undo.hidden, false);
  assert.equal(undo.getAttribute('aria-label'), 'Undo: back to before');
  undo.focus();
  undo.click();
  assert.equal(log.length, 2, 'undo is a new entry, nothing deleted');
  assert.equal(log[1].level, null);
  assert.match(root.textContent, /Right knee · No rating yet/, 'undone to no rating: nothing saved now, never 0');
  assert.equal(undo.hidden, true);
  assert.notEqual(doc.active, undo, 'focus moves to the reading now selected');
});

test('A tap on the figure away from every area clears the choice; an area tap chooses again', () => {
  const { root, button, state } = desk();
  const figure = root.all().find(e => e.getAttribute('class') === 'me-art');
  figure.handlers.get('click')({ target: { closest: () => null } });
  assert.equal(state.area, null);
  assert.match(root.textContent, /No area chosen/);
  assert.match(root.textContent, /Tap a body area to rate it\./);
  assert.equal(button('7 out of 10').disabled, true);
  marks(root).find(m => m.id === 'left_knee').g.click();
  assert.equal(state.area, 'left_knee');
  assert.equal(button('7 out of 10').disabled, false);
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

test('R10-02, B18: one 0 to 10 row named for the area, each number with its band; no Pain, Stiffness, Weakness switch', () => {
  const { root, button, state, body } = desk();
  const group = root.all().find(e => e.getAttribute('role') === 'group');
  assert.equal(group.getAttribute('class'), 'me-scale');
  const keys = () => group.all().filter(e => e.tagName === 'button');
  assert.equal(keys().length, 11);
  assert.equal(group.getAttribute('aria-label'), 'Right knee, 0 to 10');
  assert.deepEqual(keys().map(b => b.getAttribute('aria-label')), [
    '0 out of 10, weakness', '1 out of 10, weakness', '2 out of 10, weakness', '3 out of 10, stiffness', '4 out of 10, stiffness',
    '5 out of 10, stiffness', '6 out of 10, stiffness', '7 out of 10, pain', '8 out of 10, pain', '9 out of 10, pain', '10 out of 10, pain']);
  for (const kind of ['Pain', 'Stiffness', 'Weakness']) assert.equal(button(kind), undefined, 'no ' + kind + ' switch');
  assert.equal(root.all().find(e => /me-symptoms/.test(e.getAttribute('class') || '')), undefined);
  // The three bands are labelled, each under its own numbers (review HC76: a label under the wrong numbers when the
  // row wrapped), and the question is plain.
  const bands = group.children;
  assert.deepEqual(bands.map(b => b.getAttribute('class')), ['me-band', 'me-band', 'me-band']);
  assert.deepEqual(bands.map(b => b.getAttribute('data-band')), ['weak', 'stiff', 'pain']);
  assert.deepEqual(bands.map(b => b.children.map(c => c.getAttribute('class'))), Array(3).fill(['me-band-keys', 'me-band-label']),
    'the numbers first, the label beneath');
  assert.deepEqual(bands.map(b => b.children[0].children.map(k => k.textContent)),
    [['0', '1', '2'], ['3', '4', '5', '6'], ['7', '8', '9', '10']], 'each band group holds exactly its numbers');
  assert.deepEqual(bands.map(b => b.children[1].textContent), ['Weakness 0 to 2', 'Stiffness 3 to 6', 'Pain 7 to 10']);
  assert.ok(bands.every(b => b.children[1].getAttribute('aria-hidden') === 'true'), 'the labels are not read twice');
  for (const b of bands) for (const k of b.children[0].children) assert.equal(k.getAttribute('data-band'), b.getAttribute('data-band'));
  assert.match(root.textContent, /How does it feel\?/);
  assert.equal('kind' in state, false);
  // An area with part of the scale offers only those numbers: the head, 7 to 10.
  root.all().find(e => e.tagName === 'select').handlers.get('change')({ target: { value: 'head' } });
  assert.equal(state.area, 'head');
  assert.equal(group.getAttribute('aria-label'), 'Head, 7 to 10');
  assert.deepEqual(keys().filter(b => !b.disabled).map(b => b.textContent), ['7', '8', '9', '10']);
  button('6 out of 10').click();
  assert.deepEqual(body.pains, [], 'a number the area does not offer is not taken');
  button('8 out of 10').click();
  assert.deepEqual(body.pains, [{ area: 'head', level: 8 }]);
  assert.match(root.all().find(e => e.getAttribute('class') === 'me-current').textContent, /^Head · 8\/10 · Pain/);
});

// Seven readings: four samples and three saved entries, so the strip under Over time has two pages.
function seven() {
  const d = desk();
  d.button('7 out of 10').click();
  d.button('3 out of 10').click();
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

test('R10-06: the change from an entry made today gives hours and minutes, like its caption; an older one its day', () => {
  const now = new Date(), at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 12, 46).toISOString();
  assert.equal(changeText([{ at, source: 'Entry', level: 7 }], 3), '4 points lower than 7/10 at 00:12.');
  assert.equal(changeText([{ at, source: 'Entry', level: 7 }], 7), 'Unchanged since 00:12 (7/10).');
  assert.equal(changeText([{ at, source: 'Entry', level: 7 }], null), 'Last reported 7/10 at 00:12.');
  const before = new Date(2026, 10, 13, 15, 12).toISOString();
  assert.equal(changeText([{ at: before, source: 'Entry', level: 7 }], null), 'Last reported 7/10 on 13 Nov.');
});

test('R11-02: fictional samples are named by day only; a saved entry keeps its time to the second', () => {
  const { story } = seven();
  const names = story().children.map(b => b.getAttribute('aria-label'));
  assert.ok(names.some(n => /^Sample \d{1,2} \w{3} \d+ of 10$/.test(n)), names.join(' | '));
  assert.ok(names.some(n => /^Entry \d{1,2} \w{3} \d\d:\d\d:\d\d 3 of 10$/.test(n)), names.join(' | '));
});

test('The saved shortcut keeps zero, skips gaps, reads one value per area and keeps the editable draft separate', () => {
  // Midday in the machine's own time zone: the page shows local dates, so the day is the same in every time zone.
  const visit=(day, pains) => ({ at:new Date(2026, 10, day, 12).toISOString(), source:'Visit', pains });
  // Folded as the visit folds them (B18): one value per area at each check, whatever kind it was saved as.
  const { root, button }=desk([visit(17,[{area:'knees',kind:'pain',level:0}]),
    visit(18,[{area:'knees',kind:'stiff',level:7}]),visit(19,[])]);
  const shortcut=root.all().find(el=>el.getAttribute('class')==='me-prior');
  assert.match(shortcut.textContent,/Last saved · 7\/10 · 18 Nov 2026/);
  button('3 out of 10').click();
  shortcut.click();
  assert.match(root.textContent,/Right knee · 7\/10 · Pain/);
  assert.equal(button('Return to now'),doc.active);
  button('Return to now').click();
  assert.match(root.textContent,/Right knee · 3\/10 · Stiffness · \d{1,2} \w{3}/,'T-18: the latest saved value leads, with its band and date');
  assert.match(shortcut.textContent,/^Previous check · 7\/10 · 18 Nov 2026/,'the earlier value is named as the previous one');
  // An area with nothing saved: the chip keeps its place (invisible, disabled), so the scale does not move.
  root.all().find(e => e.tagName === 'select').handlers.get('change')({ target: { value: 'left_hip' } });
  assert.equal(shortcut.hidden,false);
  assert.equal(shortcut.getAttribute('data-empty'),'true');
  assert.equal(shortcut.disabled,true);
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
  assert.deepEqual(body.pains, [{ area: 'right_knee', level: 7 }]);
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
  assert.deepEqual(readingsFor(saved, { area: 'left_knee' }, map).map(r => r.level), [5]);
  assert.deepEqual(readingsFor(saved, { area: 'right_knee' }, map).map(r => r.level), [5]);
  assert.deepEqual(readingsFor(saved, { area: 'left_hip' }, map).map(r => r.level), [undefined]);
  // A side's own entry wins over the older pair entry in the same check.
  const both = [{ at, source: 'Visit', pains: [{ area: 'knees', kind: 'pain', level: 5 }, { area: 'right_knee', kind: 'pain', level: 8 }] }];
  assert.deepEqual(readingsFor(both, { area: 'right_knee' }, map).map(r => r.level), [8]);
  const { root, state } = desk(saved);
  state.samples = false;
  marks(root).find(m => m.id === 'left_knee').g.click();
  assert.ok(root.all().some(e => e.getAttribute('class') === 'me-change' && /Last reported 5\/10 on/.test(e.textContent)));
});

test('B17: one mark per area, no extra symptom marks above the rings (Dinis, 14 Dec 2026: "those dots above are weird")',()=>{
  const {root,button,body}=desk();
  for(const n of [3,0,7]) button(n+' out of 10').click();
  assert.deepEqual(body.pains,[{area:'right_knee',level:7}],'one value per area: the last number chosen');
  const all=root.all();
  assert.ok(!all.some(e=>e.getAttribute?.('data-symptom')),'no symptom marks above the rings');
  assert.ok(!all.some(e=>/me-signals/.test(e.getAttribute?.('class')||'')),'no key line for the removed marks');
  // The ring carries the area's one value: the right knee's ring is the 7's colour, and the left knee (never rated)
  // has no ring.
  const right=marks(root).filter(m=>m.id==='right_knee');
  assert.equal(right.length,1);
  assert.ok(right[0].g.all().some(e=>e.tagName==='circle'&&e.getAttribute('opacity')==='0.34'));
  const left=marks(root).find(m=>m.id==='left_knee');
  assert.ok(!left.g.all().some(e=>e.getAttribute('opacity')==='0.34'));
});

// T-18 point 3 (ChatGPT review of the first visit, 14 Dec 2026): "Unrated" read like missing history. A saved value
// leads, with its date and a smaller "Add a rating"; only an area with nothing saved says "No rating yet"; never 0.
test('T-18: the editor leads with the latest saved value and its date; only an empty area says No rating yet', () => {
  // Midday in the machine's own time zone (the page shows local dates).
  const visit = (day, pains) => ({ at: new Date(2026, 11, day, 12).toISOString(), source: 'Visit', pains });
  const { root, button } = desk([visit(10, [{ area: 'right_knee', kind: 'pain', level: 5 }]),
    visit(12, [{ area: 'right_knee', kind: 'pain', level: 3 }, { area: 'left_knee', kind: 'pain', level: 1 }])]);
  const summary = root.all().find(e => e.getAttribute('class') === 'me-current');
  assert.equal(summary.textContent, 'Right knee · 3/10 · Stiffness · 12 DecAdd a rating');
  assert.equal(summary.children.at(-1).getAttribute('class'), 'me-add', 'the prompt is a smaller line of its own');
  assert.doesNotMatch(root.textContent, /Unrated/);
  const score = root.all().find(e => e.tagName === 'strong' && e.children.length === 1 && /^(–|\d+)$/.test(e.textContent));
  assert.equal(score.textContent, '–', 'no draft rating: shown as missing, not 0');
  marks(root).find(m => m.id === 'left_knee').g.click();
  assert.equal(summary.textContent, 'Left knee · 1/10 · Weakness · 12 DecAdd a rating', 'the other knee keeps its own value');
  marks(root).find(m => m.id === 'right_hip').g.click();
  assert.equal(summary.textContent, 'Right hip · No rating yet');
});

// T-18 point 4: 7 then 3 reads "Previous entry · 7/10" beside "Latest · 3/10", saved where the visit keeps it.
test('T-18: two entries read Previous entry and Latest, saved in this tab (rehearsal) or in your Drive (live)', () => {
  for (const live of [false, true]) {
    const pains = [], log = [];
    const body = { map, pains, setPains(p) {
      for (const e of p) log.push({ at: new Date(2026, 11, 14, 9, log.length).toISOString(), source: 'Entry', pains: [e] });
      body.pains = p;
    } };
    const root = meDesk(doc, h, { body, state: { area: 'right_knee', view: 'Front' }, saved: [], live, load: null,
      next: null, entries: () => log, latest: () => log.length ? [{ ...log.at(-1).pains[0], at: log.at(-1).at }] : [] });
    const button = name => root.all().find(e => e.tagName === 'button' && (e.getAttribute('aria-label')?.startsWith(name + ', ') || e.textContent === name));
    button('7 out of 10').click();
    button('3 out of 10').click();
    const shortcut = root.all().find(e => e.getAttribute('class') === 'me-prior');
    assert.match(shortcut.textContent, /^Previous entry · 7\/10 · 14 Dec 2026/);
    const where = root.all().find(e => e.getAttribute('class') === 'me-where');
    assert.equal(where.hidden, false);
    assert.equal(where.textContent, live ? 'saved in your Drive' : 'saved in this tab');
    assert.match(root.textContent, live ? /Latest3 \/ 10saved in your Drive/ : /Latest3 \/ 10saved in this tab/);
    assert.doesNotMatch(root.textContent, /Saved entry|Last saved/);
  }
});

test('3D desk reads saved ratings, keeps edits through rotation and presets, and supports 2D', async t => {
  const { project } = await import('../site/js/twin-mesh.mjs');
  const make = doc.createElement, labels = [];
  t.after(() => { doc.createElement = make; });
  const previous = globalThis.ImageData, cancel = globalThis.cancelAnimationFrame;
  t.after(() => { globalThis.ImageData = previous; globalThis.cancelAnimationFrame = cancel; });
  globalThis.ImageData = class {};
  globalThis.cancelAnimationFrame = () => {};
  const ctx = new Proxy({ fillText: v => labels.push(v) }, { get: (o, k) => o[k] ?? (() => {}) });
  doc.createElement = tag => {
    const el = make(tag);
    if (tag === 'canvas') Object.assign(el, { ownerDocument: doc, getContext: () => ctx, setPointerCapture() {},
      getBoundingClientRect: () => ({ width: 300, height: 470, left: 0, top: 0 }) });
    return el;
  };
  const { root, button, state, log } = desk([{ source: 'Visit', at: '2026-12-12T10:00:00Z',
    pains: [{ area: 'right_knee', level: 3, kind: 'pain' }] }], { live: true });
  const change = (label, value, event = 'change') => root.all().find(el =>
    el.getAttribute('aria-label') === label).handlers.get(event)({ target: { value } });
  assert.equal(labels.at(-1), '3');
  button('7 out of 10').click();
  change('Figure shape', 'female');
  change('Figure size', 'larger');
  change('Rotate Digital Me', '236', 'input');
  assert.equal(state.view, 'Back');
  button('Front').click();
  assert.equal(labels.at(-1), '7');
  button('Switch to 2D').click();
  assert.equal(state.flat, true);
  button('Switch to 3D').click();
  button('0 out of 10').click();
  assert.equal(labels.at(-1), '0');
  button('Undo').click();
  assert.equal(labels.at(-1), '7');
  const canvas = root.all().find(e => e.tagName === 'canvas');
  const [clientX, clientY] = project(0, false, 'female', 'larger', 'right_knee').find(p => p.id === 'left_knee').p;
  for (const type of ['pointerdown', 'pointerup']) canvas.handlers.get(type)({ type, clientX, clientY, pointerId: 1, isPrimary: true, button: 0 });
  assert.equal(state.area, 'left_knee');
  assert.equal(log.length, 3);
});
