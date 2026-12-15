import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { bodyPanel } from '../site/js/body-figure.mjs';
import { meDesk } from '../site/js/me-desk.mjs';
import { linkedAnswers } from '../site/js/area-questions.mjs';
const map = readJSON('site/api/latest/data/body-map.json');

class Node {
  attrs = new Map(); events = {}; children = []; value = ''; style = { setProperty() {} };
  constructor(tag) { this.tag = tag; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return this.attrs.get(k); }
  append(...kids) { this.children.push(...kids); if (this.tag === 'select') this.value = kids[0]?.value; }
  replaceChildren(...kids) { this.children = kids; }
  set textContent(v) { this.children = [String(v)]; }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
  addEventListener(t, f) { this.events[t] = f; }
  focus() { doc.active = this; }
  scrollIntoView(o) { this.revealed = o; }
  all() { return [this, ...this.children.flatMap(c => c instanceof Node ? c.all() : [])]; }
  querySelectorAll() { return []; }
  by(k, v) { return this.all().find(c => c.attrs.get(k) === v); }
  cls(v) { return this.by('class', v); }
}
const doc = { createElement: t => new Node(t), createElementNS: (_, t) => new Node(t) };
const h = (tag, attrs = {}, ...children) => {
  const el = new Node(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (value != null && value !== false) el.setAttribute(name, value);
  }
  el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
  return el;
};

test('Missing linked answers come first, zero and No are known, draft overrides previous', () => {
  const links = linkedAnswers(questions, map, 'brain', { sleep_hours: 0, wake_rested: false }, { sleep_quality: 4, sleep_hours: 8 });
  assert.equal(links[0].known, false);
  assert.deepEqual(links.filter(l => l.known).map(l => l.note), ['Draft · 0 hours', 'Last saved · 4 out of 5', 'Draft · No']);
});

test('Selecting a part reveals its controls and holds selection through preview and entry, then clears on read-only views', () => {
  let opened;
  const p = bodyPanel(doc, { questions, map, previous: () => ({ exercise_days: 0 }), onQuestion: id => { opened = id; } });
  const root = p.root, knee = root.by('data-area', 'right_knee'), slider = root.by('id', 'pain-level');
  p.update({}, '', true);
  knee.events.click();
  assert.equal(knee.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(root.cls('pain-grid').revealed, { block: 'nearest', inline: 'nearest' });
  assert.match(root.cls('area-questions').textContent, /3 linked questions · 2 unanswered/);
  const links = root.cls('area-answers').children;
  assert.match(links.at(-1).textContent, /Update.*Last saved · 0 days a week/);
  links[0].events.click();
  assert.equal(opened, 'steps_estimate');
  slider.value = '6';
  slider.events.input();
  assert.equal(knee.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(p.pains, []);
  root.cls('actions pain-add').children[0].events.click();
  assert.equal(knee.getAttribute('aria-pressed'), 'true');
  assert.equal(p.pains[0].level, 6);
  const brain = root.by('data-area', 'brain');
  brain.events.keydown({ key: 'Enter' });
  assert.equal(brain.getAttribute('aria-pressed'), 'true');
  assert.equal(knee.getAttribute('aria-pressed'), 'false');
  assert.equal(doc.active, root.by('id', 'pain-area'));
  assert.equal(root.cls('body-reading').hidden, true, 'do not show the knees as the brain rating');
  p.update({}, '', false, []);
  assert.equal(brain.getAttribute('aria-pressed'), 'false');
  assert.equal(root.cls('area-questions').hidden, true);
  assert.equal(root.cls('area-answers').children.length, 0);
});

test('History opens the matching view, keeps the latest saved reference out of the draft and links back to editable questions', () => {
  const state = { area: 'right_knee', view: 'Front', log: [] };
  const body = { map, pains: [], setPains(p) { this.pains = p; } };
  const visit = (n, level) => ({ source: 'Visit', at: '2026-11-0' + n + 'T12:00:00Z',
    pains: [{ area: 'lower_back', kind: 'stiff', level }] });
  let opened;
  const root = meDesk(doc, h, { body, state, saved: [visit(4, 4), visit(1, 8)], live: true,
    initialArea: 'lower_back', questions, answers: {}, onQuestion: id => { opened = id; } });
  assert.equal(state.view, 'Back');
  assert.equal(state.area, 'lower_back');
  assert.equal(root.by('data-part', 'lower_back').cls('me-reference').tag, 'circle');
  assert.match(root.cls('me-prior').textContent, /Last saved · 4\/10/);
  // B18: the back uses 3 to 10 (stiffness and pain); 0 to 2 stay in the row, not offered.
  assert.equal(root.by('aria-label', '2 out of 10, weakness').disabled, true);
  assert.deepEqual(body.pains, []);
  root.cls('area-answers').children[0].events.click();
  assert.equal(opened, 'sitting_hours');
  root.by('aria-label', '3 out of 10, stiffness').events.click();
  assert.equal(root.cls('me-reference'), undefined);
  assert.deepEqual(body.pains, [{ area: 'lower_back', level: 3 }]);
  root.cls('me-prior').events.click();
  assert.ok(root.cls('area-questions').hidden, 'never edit a historical snapshot');
});

test('The compact portrait has only visible keyboard regions, separate sides and saved zero without copying it', () => {
  const p = bodyPanel(doc, { questions, map, unified: true, previousRating: area =>
    area === 'right_knee' ? {level:0, at:'2026-11-01T12:00:00Z'} : null });
  const root = p.root;
  p.update({}, '', true);
  assert.equal(root.all().filter(e => e.tag === 'svg').length, 1);
  assert.equal(root.cls('body-svg'), undefined);
  assert.ok(root.cls('me-art'));
  const focusable = () => root.all().filter(e => e.getAttribute('tabindex') === '0');
  assert.equal(focusable().length, 1);
  root.by('data-area','right_knee').events.keydown({key:'Enter'});
  assert.equal(doc.active, root.by('id','pain-area'));
  assert.match(root.cls('rail-prior').textContent, /Last saved · 0\/10/);
  assert.equal(p.pains.length, 0);
  const level = root.by('id','pain-level');
  level.value = '8';
  level.events.input();
  assert.match(root.cls('rail-cue').textContent,/Right knee · Problem · calculated/);
  assert.equal(root.by('data-area','left_knee').getAttribute('data-level'),'none');
  root.cls('me-views').children[2].events.click();
  assert.equal(root.by('data-area','left_knee'), undefined);
  assert.equal(focusable().length, 1);
  focusable()[0].events.keydown({key:'ArrowDown'});
  assert.equal(doc.active,root.by('data-area','lungs'));
  root.by('data-area','brain').events.click();
  assert.equal(root.cls('rail-prior').hidden,true);
  assert.match(root.cls('rail-cue').textContent,/Brain/);
});
