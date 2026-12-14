// /admin/questions/: every question documented from the live data files (Dinis, 13 Dec 2026: "a place on the site
// that has these questions fully documented"). Rendered into a minimal fake DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderQuestions } from '../site/js/admin-questions.mjs';
import { quickSet } from '../site/api/latest/body-score.mjs';

const read = p => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const { questions } = JSON.parse(read('api/latest/data/questions.json'));
const map = JSON.parse(read('api/latest/data/body-map.json'));

function fakeDoc() {
  const byId = new Map();
  const make = tag => {
    const el = { tagName: tag.toUpperCase(), attrs: {}, children: [], style: {},
      setAttribute(k, v) { this.attrs[k] = v; if (k === 'id') byId.set(v, this); },
      getAttribute(k) { return this.attrs[k]; },
      append(c) { this.children.push(c); },
      replaceChildren(...c) { this.children = c; },
      get textContent() { return this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); } };
    return el;
  };
  const doc = { createElement: make, getElementById: id => byId.get(id), querySelectorAll: () => [] };
  for (const id of ['q-summary', 'q-quick', 'q-sections', 'q-levels']) make('div').setAttribute('id', id);
  return doc;
}

test('every question is documented with its wording, answer, typical range, Quick check and body areas', () => {
  const doc = fakeDoc();
  const { sections, quick } = renderQuestions(doc, questions, map);
  const text = doc.getElementById('q-sections').textContent;
  assert.equal(sections.length, new Set(questions.map(q => q.section)).size);
  for (const q of questions) {
    assert.ok(text.includes(q.text), q.id);
    assert.ok(text.includes(q.id), `${q.id}: identifier`);
    for (const l of map.questions[q.id] ?? []) assert.ok(text.includes(`weight ${l.weight}`), `${q.id}: ${l.area}`);
  }
  assert.deepEqual(quick.map(q => q.id), quickSet(questions, map, 8).map(q => q.id));
  assert.equal(doc.getElementById('q-quick').children.length, 8);
  assert.match(doc.getElementById('q-summary').textContent, /^18 questions in \d sections/);
  assert.match(text, /Mostly regular · Sometimes regular · Mostly irregular/);
  assert.match(text, /0 to 16 hours, in steps of 0\.5/);
  assert.equal(doc.getElementById('q-levels').children.length, map.levels.length);
});

test('the page is static: no Google, no storage, text only through textContent, linked from the admin pages', () => {
  const js = read('js/admin-questions.mjs');
  assert.doesNotMatch(js, /innerHTML|googleapis|localStorage|gis\.mjs/);
  const html = read('admin/questions/index.html');
  assert.match(html, /connect-src 'self'; base-uri/);
  assert.match(read('admin/index.html'), /href="questions\/">Questions<\/a>/);
  assert.match(read('admin/digital-me/index.html'), /href="\.\.\/questions\/">Questions<\/a>/);
});
