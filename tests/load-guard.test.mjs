// R3-01: when a visit module does not arrive or throws while loading, the screen says so instead of
// "Opening the questionnaire…" for ever; without JavaScript only the noscript line shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../site/js/load-guard.js', import.meta.url), 'utf8');

// A small DOM: #screen with its noscript child, enough for the guard.
function page() {
  const listeners = { doc: {}, win: {} }, timers = [];
  const make = (tag) => ({ tagName: tag, dataset: {}, children: [], textContent: '', parentNode: null, append(c) { this.children.push(c); } });
  const noscript = make('NOSCRIPT');
  const screen = { ...make('DIV'), dataset: { opening: 'Opening the questionnaire…' }, children: [noscript],
    querySelector(sel) { if (sel === ':scope > :not(noscript)') return this.children.find(c => c.tagName !== 'NOSCRIPT') ?? null; return null; },
    prepend(c) { c.parentNode = this; this.children.unshift(c); },
    set textContent(t) { this.children = []; this.text = t; }, get textContent() { return this.text ?? ''; } };
  const document = {
    readyState: 'loading', body: { dataset: { mode: 'google' } },
    getElementById: id => (id === 'screen' ? screen : null),
    querySelector: sel => (sel === '#screen [data-loading]' ? screen.children.find(c => 'loading' in c.dataset) ?? null : null),
    createElement: make,
    addEventListener: (t, f) => { (listeners.doc[t] ??= []).push(f); },
  };
  class HTMLScriptElement { constructor(src) { this.src = src; } }
  const context = { document, HTMLScriptElement, addEventListener: (t, f) => { (listeners.win[t] ??= []).push(f); }, setTimeout: (f, ms) => timers.push([f, ms]) };
  vm.runInNewContext(source, context);
  return { screen, document, listeners, timers, HTMLScriptElement, ready() { listeners.doc.DOMContentLoaded.forEach(f => f()); } };
}
const loading = s => s.children.find(c => 'loading' in c.dataset);

test('the guard writes the page\'s own waiting line, then a slow-connection line after 10 seconds', () => {
  const p = page(); p.ready();
  assert.equal(loading(p.screen).textContent, 'Opening the questionnaire…');
  assert.deepEqual(p.timers.map(([, ms]) => ms), [10000]);
  p.timers[0][0]();
  assert.equal(loading(p.screen).textContent, 'Still opening. On a slow connection this can take a minute.');
});

test('a visit-page.mjs that does not arrive (or a static import of it) replaces the waiting line with a message', () => {
  const p = page(); p.ready();
  p.listeners.doc.error.forEach(f => f({ target: new p.HTMLScriptElement('https://x.test/js/visit-page.mjs?v=abc') }));
  assert.match(p.screen.textContent, /^The visit could not load: a file did not arrive or did not run\./);
});

test('an error before the page is parsed still shows the message once the screen exists', () => {
  const p = page();
  p.listeners.win.error.forEach(f => f({ filename: 'https://x.test/api/latest/questionnaire.mjs?v=abc' }));
  p.ready();
  assert.match(p.screen.textContent, /could not load/);
});

test('once the visit has drawn its screen, later errors and the timer leave it alone', () => {
  const p = page(); p.ready();
  p.screen.children = [{ tagName: 'H2', dataset: {}, textContent: 'Your checks' }];
  p.listeners.win.error.forEach(f => f({ filename: 'https://x.test/js/visit.mjs' }));
  p.timers[0][0]();
  assert.equal(p.screen.children[0].textContent, 'Your checks');
  p.listeners.doc.error.forEach(f => f({ target: { src: 'https://x.test/js/visit-page.mjs' } })); // not a script element
  assert.equal(p.screen.children[0].textContent, 'Your checks');
});

test('both visit pages load the guard first and keep only the noscript line in #screen', () => {
  for (const [page, opening] of [['visit', 'Opening the questionnaire…'], ['google', 'Preparing your check-up…']]) {
    const html = readFileSync(new URL(`../site/${page}/index.html`, import.meta.url), 'utf8');
    assert.ok(html.indexOf('js/load-guard.js') < html.indexOf('js/visit-page.mjs'), page);
    assert.ok(html.includes(`<div id="screen" tabindex="-1" data-opening="${opening}"><noscript><p>This visit needs JavaScript. No data has been saved.</p></noscript></div>`), page);
  }
});
