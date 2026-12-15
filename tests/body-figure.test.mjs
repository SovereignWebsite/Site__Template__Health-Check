import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { bodyPanel, hitShape, regionName, KEY_ORDER, HINT } from '../site/js/body-figure.mjs';
import { adaptNote, mountBody } from '../site/js/visit-body.mjs';
import { quickSet, adaptQuick } from '../site/api/latest/body-score.mjs';

const map = readJSON('site/api/latest/data/body-map.json');

// A small DOM: enough for bodyPanel to build, draw and take keys and clicks.
class El {
  children = []; attributes = new Map(); handlers = new Map(); value = ''; open = false; hidden = false; focused = 0;
  constructor(tag) { this.tagName = tag; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); if (k === 'value' || k === 'id') this[k] = String(v); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  append(...kids) { this.children.push(...kids); if (this.tagName === 'select' && !this.value) this.value = kids[0]?.value ?? ''; }
  replaceChildren(...kids) { this.children = kids; }
  set textContent(v) { this.children = [String(v)]; }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
  addEventListener(t, fn) { this.handlers.set(t, fn); }
  emit(t, e = {}) { return this.handlers.get(t)?.({ target: this, preventDefault() {}, ...e }); }
  focus() { this.focused++; doc.active = this; }
  get style() { return {}; }
  all() { return [this, ...this.children.flatMap(c => c instanceof El ? c.all() : [])]; }
  querySelectorAll() { return []; }
  querySelector(sel) {
    return this.all().find(e => sel[0] === '#' ? e.id === sel.slice(1) : (e.getAttribute('class') || '').split(' ').includes(sel.slice(1)));
  }
  after(el) { this.next = el; }
}
const doc = { createElement: t => new El(t), createElementNS: (_, t) => new El(t), active: null };

function panel() {
  const p = bodyPanel(doc, { questions, map, onPains() {} });
  p.update({}, '', true);
  const regions = p.root.all().filter(e => e.getAttribute('class') === 'region');
  const byArea = id => regions.find(g => g.getAttribute('data-area') === id);
  const select = p.root.all().find(e => e.id === 'pain-area');
  return { p, regions, byArea, select };
}

test('R8-05: every area on the figure is a named button, one Tab stop with arrow keys between areas', () => {
  const { p, regions, byArea, select } = panel();
  assert.equal(regions.length, map.areas.length);
  const svg = p.root.all().find(e => e.tagName === 'svg');
  assert.equal(svg.getAttribute('role'), 'group', 'not role img, which would hide its buttons');
  for (const g of regions) {
    assert.equal(g.getAttribute('role'), 'button');
    assert.match(g.getAttribute('aria-label'), /^[A-Z][^,]+, (no answer yet|Fine|Watch|Problem)/);
  }
  assert.deepEqual(regions.filter(g => g.getAttribute('tabindex') === '0').map(g => g.getAttribute('data-area')), [KEY_ORDER[0]]);
  byArea(KEY_ORDER[0]).emit('keydown', { key: 'ArrowDown' });
  assert.equal(doc.active, byArea(KEY_ORDER[1]));
  assert.deepEqual(regions.filter(g => g.getAttribute('tabindex') === '0'), [byArea(KEY_ORDER[1])]);
  byArea(KEY_ORDER[0]).emit('keydown', { key: 'ArrowUp' });
  assert.equal(doc.active, byArea(KEY_ORDER.at(-1)), 'wraps round');
  byArea('right_knee').emit('keydown', { key: 'Enter' });
  assert.equal(select.value, 'right_knee');
  assert.equal(doc.active, select, 'Enter moves on to the form, with the area chosen');
  byArea('heart').emit('keydown', { key: ' ' });
  assert.equal(select.value, 'heart');
  byArea('left_ankle_foot').emit('click');
  assert.equal(select.value, 'left_ankle_foot');
});

test('every clickable area is named from the moment it is drawn, in source order too (axe aria-command-name)', () => {
  const src = readFileSync(new URL('../site/js/body-figure.mjs', import.meta.url), 'utf8');
  assert.match(src, /role: 'button', tabindex: [^}]*'aria-label': label\[id\] \}/, 'aria-label given where the button is made');
  const { regions } = panel();
  for (const g of regions) {
    assert.ok((g.getAttribute('aria-label') || '').trim(), g.getAttribute('data-area'));
    const title = g.children?.find?.(c => c.tagName === 'title');
    if (title) assert.ok(title.textContent.trim(), 'title for ' + g.getAttribute('data-area'));
  }
});

test('the rating form\'s summary has text from the start (axe summary-name)', () => {
  const src = readFileSync(new URL('../site/js/body-figure.mjs', import.meta.url), 'utf8');
  assert.match(src, /const prompt = h\('summary', \{\}, 'Choose an area to rate'\)/);
  const { p } = panel();
  for (const s of p.root.all().filter(e => e.tagName === 'summary')) assert.ok(s.textContent.trim(), 'every summary has text');
});

test('R8-05: the name gives the level and any pain entered', () => {
  // B18: one rating per area, named with its band: 7 of 10 is pain.
  assert.equal(regionName('Knees', 'Problem', [{ kind: 'pain', level: 7 }]), 'Knees, Problem: 7 of 10, pain');
  assert.equal(regionName('Knees', 'Watch', [{ level: 4 }]), 'Knees, Watch: 4 of 10, stiffness');
  assert.equal(regionName('Neck', undefined), 'Neck, no answer yet');
  const { p, byArea, select } = panel();
  select.value = 'right_knee';
  p.root.all().find(e => e.id === 'pain-level').value = '8';
  p.root.all().find(e => e.tagName === 'button' && /Add to my body map/.test(e.textContent)).emit('click');
  assert.match(byArea('right_knee').getAttribute('aria-label'), /^Right knee, \w+: 8 of 10, pain$/);
});

test('Choosing the right knee leaves it unrated. Lowering a value previews the correction before Add.', () => {
  const { p, byArea } = panel();
  const knee = byArea('right_knee'), level = p.root.querySelector('#pain-level');
  const output = p.root.all().find(e => e.tagName === 'output');
  const add = p.root.all().find(e => e.tagName === 'button' && /Add to my body map/.test(e.textContent));
  knee.emit('click');
  assert.equal(output.textContent, '–');
  assert.equal(knee.getAttribute('aria-label'), 'Right knee, no answer yet');
  assert.deepEqual(p.pains, []);
  level.value = '8';
  level.emit('input');
  add.emit('click');
  assert.equal(knee.getAttribute('data-level'), 'Problem');
  level.value = '2';
  level.emit('input');
  assert.equal(knee.getAttribute('aria-label'), 'Right knee, Fine: 2 of 10, weakness');
  assert.equal(p.pains[0].level, 8);
  const box = p.root.querySelector('.pain-box');
  box.open = false;
  box.emit('toggle');
  assert.equal(knee.getAttribute('data-level'), 'Problem');
  knee.emit('click');
  assert.equal(level.value, '8');
  level.value = '0';
  level.emit('input');
  add.emit('click');
  assert.deepEqual(p.pains, [{ area: 'right_knee', level: 0 }]);
  assert.equal(output.textContent, '0 · Weakness');
  p.root.all().find(e => e.tagName === 'button' && /Remove Right knee/.test(e.textContent)).emit('click');
  assert.equal(output.textContent, '–');
  assert.equal(knee.getAttribute('data-level'), 'none');
});

test('The compact editor follows incoming ratings, has no kind switch, and preserves questionnaire signals (B18)', () => {
  const { p, byArea, select } = panel();
  const knee = byArea('right_knee'), level = p.root.querySelector('#pain-level');
  // One number per area: no "What kind" choice (B18, v0.9).
  assert.equal(p.root.querySelector('#pain-kind'), undefined);
  assert.match(p.root.textContent, /Weakness 0 to 2 · Stiffness 3 to 6 · Pain 7 to 10/);
  knee.emit('click');
  const pain = { area: 'right_knee', level: 9 };
  p.update({}, '', true, [pain]);
  assert.equal(level.value, '9');
  level.value = '4';
  level.emit('input');
  assert.equal(knee.getAttribute('data-level'), 'Watch');
  assert.equal(level.getAttribute('aria-valuetext'), '4 of 10, stiffness');
  select.value = 'right_hip';
  select.emit('change');
  assert.match(level.getAttribute('aria-valuetext'), /Unrated/);
  knee.emit('click');
  assert.equal(level.value, '9');
  // An area with part of the scale: the head offers 7 to 10 only.
  select.value = 'head';
  select.emit('change');
  assert.deepEqual([level.getAttribute('min'), level.getAttribute('max'), level.value], ['7', '10', '7']);
  assert.match(level.getAttribute('aria-valuetext'), /Unrated\. Add to record 7\./);
  knee.emit('click');
  assert.deepEqual([level.getAttribute('min'), level.getAttribute('max')], ['0', '10']);
  p.update({ exercise_days: 0 }, '', true, []);
  level.value = '1';
  level.emit('input');
  assert.equal(knee.getAttribute('data-level'), 'Problem');
  p.update({}, '', false, [pain]);
  assert.equal(knee.getAttribute('aria-label'), 'Right knee, Problem: 9 of 10, pain');
  // The doctor view shows a saved check's one value per area with its band word.
  assert.match(p.root.querySelector('.body-list').textContent, /Right knee: Problem \(9 of 10, pain\)/);
  p.reset();
  assert.equal(knee.getAttribute('data-level'), 'none');
  assert.match(level.getAttribute('aria-valuetext'), /Unrated/);
});

test('The folded figure separates a reported rating from the calculated map band, including zero and preview', () => {
  const { p, byArea } = panel();
  const header = p.root.children[0];
  const reported = header.querySelector('.body-reading');
  assert.ok(reported.hidden);
  p.update({}, '', true, [{ area: 'right_knee', kind: 'pain', level: 3 }]);
  assert.equal(p.root.open, false);
  assert.equal(reported.textContent, 'Reported · Right knee 3/10, stiffness');
  assert.match(p.root.textContent, /Map · Right knee · Watch/);
  p.update({ exercise_days: 0 }, '', true, [{ area: 'right_knee', kind: 'pain', level: 0 }]);
  assert.equal(reported.textContent, 'Reported · Right knee 0/10, weakness');
  assert.match(p.root.textContent, /Map · Right knee · Problem/);
  byArea('right_knee').emit('click');
  const slider = p.root.querySelector('#pain-level');
  slider.value = '6';
  slider.emit('input');
  assert.equal(reported.textContent, 'Preview · Right knee 6/10, stiffness');
  p.update({}, '', false, []);
  assert.ok(reported.hidden);
  assert.equal(reported.textContent, '');
  // A saved entry from before left and right reads as both knees (B5).
  p.update({}, '', false, [{ area: 'knees', kind: 'pain', level: 3 }]);
  assert.equal(reported.textContent, 'Reported · Knees (both) 3/10, stiffness');
});

test('R8-04: each part of every area has a hit target at least 24 px across at a 240 px wide figure', () => {
  const scale = 240 / 250;
  const { regions } = panel();
  for (const g of regions) {
    const hits = g.children.filter(c => c instanceof El && c.getAttribute('class') === 'hit');
    assert.ok(hits.length, 'hit shapes for ' + g.getAttribute('data-area'));
    for (const hit of hits) {
      const a = Object.fromEntries(hit.attributes);
      const [w, h] = hit.tagName === 'circle' ? [2 * a.r, 2 * a.r] : hit.tagName === 'ellipse' ? [2 * a.rx, 2 * a.ry] : [a.width, a.height];
      assert.ok(w * scale >= 24 && h * scale >= 24, g.getAttribute('data-area') + ' ' + w + 'x' + h);
      assert.equal(a.fill, 'transparent');
    }
  }
  assert.deepEqual(hitShape(['rect', { x: 72, y: 55, width: 16, height: 13, rx: 3 }]),
    ['rect', { x: 67, y: 48.5, width: 26, height: 26, rx: 3 }], 'centred on the part it stands for');
});

test('Left and right (B5): each side is its own area, drawn on the correct side, and an older "knees" entry colours both', () => {
  const { p, regions, byArea } = panel();
  assert.equal(regions.length, 25);
  // The centre of each drawn shape of an area (its hit shapes left out).
  const centres = id => byArea(id).children.filter(c => c instanceof El && c.tagName !== 'title' && c.getAttribute('class') !== 'hit')
    .map(c => c.tagName === 'rect' ? Number(c.getAttribute('x')) + Number(c.getAttribute('width')) / 2 : Number(c.getAttribute('cx')));
  // The front view faces the viewer (centred on x 80): the person's right side is on the viewer's left.
  for (const part of ['shoulder', 'arm', 'elbow', 'wrist_hand', 'hip', 'knee', 'ankle_foot']) {
    assert.ok(centres('right_' + part).every(x => x < 80) && centres('left_' + part).every(x => x > 80), part);
  }
  assert.ok(KEY_ORDER.indexOf('right_knee') < KEY_ORDER.indexOf('left_knee'), 'arrow keys go from the viewer\'s left');
  assert.equal(new Set(KEY_ORDER).size, 25);
  // A saved check from before the split: one entry for both knees.
  p.update({}, '', false, [{ area: 'knees', kind: 'pain', level: 8 }]);
  for (const id of ['left_knee', 'right_knee']) {
    assert.equal(byArea(id).getAttribute('data-level'), 'Problem', id);
    assert.match(byArea(id).getAttribute('aria-label'), /: 8 of 10, pain$/);
  }
  assert.equal(byArea('left_hip').getAttribute('data-level'), 'none');
  // A new entry on the right knee colours only the right knee.
  p.update({}, '', false, [{ area: 'right_knee', kind: 'pain', level: 8 }]);
  assert.equal(byArea('right_knee').getAttribute('data-level'), 'Problem');
  assert.equal(byArea('left_knee').getAttribute('data-level'), 'none');
  // The draft's list names an older entry as what it was.
  p.update({}, '', true, [{ area: 'knees', kind: 'pain', level: 5 }]);
  const list = p.root.querySelector('.pain-list');
  assert.match(list.textContent, /^Knees \(both\): 5 of 10, stiffness/);
});

test('R8-02: the line after an entry is true for that entry, and empty when there is nothing to say', () => {
  const quick = quickSet(questions, map, 8);
  const links = q => map.questions[q.id] ?? [];
  const label = id => map.areas.find(a => a.id === id).label;
  const quickCovers = map.areas.map(a => a.id).filter(id => quick.some(q => links(q).some(l => l.area === id)));
  const area = quickCovers.find(id => !adaptQuick(quick, questions, map, [{ area: id }]).length);
  assert.ok(area, 'an area the quick check already covers');
  const covers = id => quick.some(q => links(q).some(l => l.area === id)) ? 'quick' : '';
  assert.equal(adaptNote({ entry: { area }, n: 0 }, label(area), covers), 'The quick check already covers ' + label(area) + '.');
  assert.equal(adaptNote({ entry: { area: 'right_knee' }, n: 1 }, 'Right knee', covers), 'Added 1 question about Right knee');
  assert.equal(adaptNote({ entry: { area: 'x' }, n: 0 }, 'Elsewhere', () => ''),
    'No question in this check is about Elsewhere; it stays on your body map.');
  assert.equal(adaptNote({ entry: { area: 'x' }, n: 0 }, 'Hips', () => 'Knees'), 'The questions added for Knees already cover Hips.');
  assert.equal(adaptNote({ entry: { area: 'x' }, gone: { area: 'x' }, n: 0 }, 'Hips', covers), '');
  assert.equal(adaptNote({}, '', covers), '');
});

test('R8-02: the line clears as soon as the next entry begins', async () => {
  let root = null;
  const page = { ...doc, getElementById: () => null, querySelector: () => ({ prepend: el => { root = el; }, classList: { add() {} } }),
    defaultView: { fetch: async () => ({ ok: true, json: async () => map }), matchMedia: () => ({ matches: false }) } };
  const body = mountBody(page, questions, { answers: () => ({}) });
  for (let i = 0; i < 5 && !root; i++) await new Promise(r => setImmediate(r));
  assert.ok(root && body.quick);
  const box = root.querySelector('.pain-box'), line = box.next, select = root.querySelector('#pain-area');
  const add = root.all().find(e => e.tagName === 'button' && /Add to my body map/.test(e.textContent));
  select.value = 'right_knee';
  add.emit('click');
  assert.match(line.textContent, /Right knee/);
  assert.equal(line.hidden, false);
  select.value = 'lower_back';
  select.emit('change');
  assert.equal(line.textContent, '', 'choosing the next area clears the line about the last one');
  assert.equal(line.hidden, true);
  add.emit('click');
  assert.match(line.textContent, /Lower back/);
  assert.doesNotMatch(line.textContent, /Right knee/);
  root.all().find(e => e.getAttribute('data-area') === 'heart').emit('click');
  assert.equal(line.textContent, '', 'a tap on the figure starts a new entry too');
});

test('R9-04: the note under the figure is the caller\'s, the patient\'s own by default', () => {
  const hints = p => p.root.all().filter(e => e.getAttribute('class') === 'hint').map(e => e.textContent);
  assert.ok(hints(bodyPanel(doc, { questions, map })).includes(HINT));
  assert.match(HINT, /your answers/);
  const doctor = bodyPanel(doc, { questions, map, hint: 'An illustration of the patient’s answers, not a diagnosis.' });
  assert.ok(hints(doctor).includes('An illustration of the patient’s answers, not a diagnosis.'));
  assert.ok(!hints(doctor).includes(HINT));
});

// T-18 point 4: in the questionnaire the map is this check's ("Left knee, no answer yet" while the last check had 1/10
// read like lost history): it is named "This check", with a way back to the dated values on Digital Me. The doctor
// view keeps its own name and has no such button.
test('T-18: the questionnaire map is labelled This check, with a button back to the dated values', () => {
  let back = 0;
  const p = bodyPanel(doc, { questions, map, onPains() {}, title: 'This check', onDated: () => back++ });
  p.update({}, '', true);
  assert.equal(p.root.all().find(e => e.getAttribute('class') === 'body-title').textContent, 'This check');
  const line = p.root.all().find(e => (e.getAttribute('class') || '').includes('body-dated'));
  assert.match(line.textContent, /^This map shows this check only\. See your dated values on Digital Me$/);
  const button = line.children.find(c => c instanceof El && c.tagName === 'button');
  assert.equal(button.getAttribute('type'), 'button');
  button.emit('click');
  assert.equal(back, 1);
  const doctor = bodyPanel(doc, { questions, map });
  assert.equal(doctor.root.all().find(e => e.getAttribute('class') === 'body-title').textContent, 'Digital Me body map');
  assert.ok(!doctor.root.all().some(e => (e.getAttribute('class') || '').includes('body-dated')));
});
