import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadingCard } from '../site/js/visit-loading.mjs';

// A minimal DOM: elements with attributes, children and text (no layout).
class Node {
  children = []; attributes = new Map(); className = '';
  constructor(tag, ns) { this.tagName = tag; this.ns = ns; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k); }
  append(...c) { this.children.push(...c); }
  set textContent(v) { this.children = [String(v)]; }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
  all() { return [this, ...this.children.flatMap(c => c instanceof Node ? c.all() : [])]; }
}
const doc = { createElement: t => new Node(t), createElementNS: (ns, t) => new Node(t, ns) };
const STEPS = ['Connecting to Google Drive', 'Opening saved checks', 'Loading body map entries', 'Loading your change log'];

test('Loading card: every step listed from the start, marked done, now or next, with the step count and a still figure', () => {
  const card = loadingCard(doc, { steps: STEPS, at: 2, label: 'Loading body map entries…', hint: 'Matching past ratings to saved checks.' });
  assert.match(card.className, /visit-progress visit-loading/);
  const items = card.all().filter(n => n.tagName === 'li');
  assert.deepEqual(items.map(i => i.textContent), STEPS);
  assert.deepEqual(items.map(i => i.getAttribute('data-state')), ['done', 'done', 'now', 'next']);
  const bar = card.all().find(n => n.tagName === 'progress');
  assert.equal(bar.getAttribute('max'), '4');
  assert.equal(bar.getAttribute('value'), '2');
  assert.match(card.textContent, /Step 3 of 4\./);
  assert.match(card.textContent, /Loading body map entries…Matching past ratings/);
  const figure = card.all().find(n => n.className === 'load-figure');
  assert.equal(figure.getAttribute('aria-hidden'), 'true');
  assert.ok(figure.all().some(n => n.tagName === 'path' && n.ns === 'http://www.w3.org/2000/svg'));
  assert.equal(card.all().find(n => n.tagName === 'ol').getAttribute('aria-hidden'), 'true', 'the live region reads the step, not the whole list');
});

test('Loading card: the same size whatever the step (all steps and the hint line always present), and no number guessed', () => {
  const sizes = STEPS.map((_, at) => loadingCard(doc, { steps: STEPS, at, label: 'x', hint: 'y' }).all().length);
  assert.equal(new Set(sizes).size, 1);
  assert.doesNotMatch(loadingCard(doc, { steps: STEPS, at: 1, label: 'x' }).textContent, /%/);
  const css = readFileSync(new URL('../site/assets/visit.css', import.meta.url), 'utf8');
  assert.match(css, /\.visit-loading \{[^}]*min-height/);
  assert.match(css, /\.load-hint \{[^}]*min-height/);
  assert.match(css, /prefers-reduced-motion: no-preference\) \{\s*\.load-body/);
});

test('Loading card: without SVG support (the test DOM of the visit) it still renders, with an empty figure panel', () => {
  const card = loadingCard({ createElement: t => new Node(t) }, { steps: STEPS, at: 0, label: 'Connecting…' });
  assert.equal(card.all().find(n => n.className === 'load-figure').children.length, 0);
});
