// The Digital Me view builder (components/digital-me/site/viewer/elements.js): values are escaped once with esc(),
// and paint() restores them as text or attribute values, so a value can never open a tag or end an attribute.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Just enough of a DOM for paint(): fragments, elements, text nodes and attributes.
class Node {
  constructor(localName) { this.localName = localName; this.children = []; this.attributes = {}; }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(key, value) { this.attributes[key] = value; }
  replaceChildren(...nodes) { this.children = nodes.flatMap(n => n.localName === '#fragment' ? n.children : [n]); }
}
globalThis.document = {
  createDocumentFragment: () => new Node('#fragment'),
  createElement: name => new Node(name),
  createElementNS: (_, name) => new Node(name),
  createTextNode: text => ({ localName: '#text', text }),
};
const { paint, esc } = await import('../components/digital-me/site/viewer/elements.js');

const hostile = `Sleep <button data-action="x">"quoted" & 'single' > end`;

test('esc() replaces &, <, >, " and \' and leaves other text alone', () => {
  assert.equal(esc(hostile), 'Sleep &lt;button data-action=&quot;x&quot;&gt;&quot;quoted&quot; &amp; &#39;single&#39; &gt; end');
  assert.equal(esc('8.5 hours'), '8.5 hours');
  assert.equal(esc(0), '0');
  assert.equal(esc(null), '');
  assert.equal(esc('&amp;'), '&amp;amp;');
});

test('an escaped value comes back exactly, as text and as an attribute, and builds no element', () => {
  const root = new Node('div');
  paint(root, '<p title="' + esc(hostile) + '">' + esc(hostile) + '</p>');
  assert.equal(root.children.length, 1);
  const [p] = root.children;
  assert.equal(p.localName, 'p');
  assert.equal(p.attributes.title, hostile);
  assert.deepEqual(p.children, [{ localName: '#text', text: hostile }]);
});

test('an already escaped reference in data stays literal after one round trip', () => {
  const root = new Node('div');
  paint(root, '<span>' + esc('&lt;b&gt;') + '</span>');
  assert.equal(root.children[0].children[0].text, '&lt;b&gt;');
});

test('unescaped markup is still refused by the allow-list', () => {
  assert.throws(() => paint(new Node('div'), '<script>x</script>'), /Unexpected view element/);
  assert.throws(() => paint(new Node('div'), '<p onclick="x">y</p>'), /Unexpected view attribute/);
});

test('every interpolation in the viewer templates goes through esc() or a trusted builder', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../components/digital-me/site/viewer/viewer.js', import.meta.url), 'utf8');
  // Data fields that must never appear in a template unescaped.
  for (const field of ['.text', '.label', '.section', '.name', '.unit']) {
    const raw = new RegExp("(\\$\\{|'\\+)(?!esc\\()[^}'+]*" + field.replace('.', '\\.') + '\\b(?![^}]*\\))', 'g');
    const hits = [...source.matchAll(raw)].map(m => m[0]).filter(h => !/esc\(|announce|textContent/.test(h));
    assert.deepEqual(hits, [], field);
  }
});
