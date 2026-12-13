// The History dashboard draws only readable numbers: a locked (encrypted) or missing answer never becomes NaN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboard, samples } from '../site/js/dashboard.mjs';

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
