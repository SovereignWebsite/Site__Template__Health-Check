import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const script = name => readFileSync(new URL('../site/js/digital-me' + name, import.meta.url), 'utf8');

// Check the whole script before accounting for inert occurrences in the pinned
// renderer. These literals never exempt the receiver or any network/storage API.
function checkBoundary(source, renderer = false) {
  const forbidden = /\b(?:import|fetch|sendBeacon|WebSocket|XMLHttpRequest|EventSource|localStorage|sessionStorage|indexedDB|caches|cookie|google|crypto|innerHTML|outerHTML|insertAdjacentHTML)\b/i;
  assert.equal(forbidden.test(source), false, 'service, storage or injection API');
  // The renderer runs no dynamic code and opens no channel of its own; only the receiver talks to the host port.
  if (renderer) assert.equal(/\beval\s*\(|\bFunction\s*\(|\bimportScripts\b|\bpostMessage\b|\bsrcdoc\b|\bWorker\b/.test(source), false, 'dynamic code, workers or a second channel');
  if (renderer) {
    // Namespace names are DOM identifiers, never request destinations.
    source = source.replace(/\.createElementNS\("http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xhtml)",/g, '');
    // GLSL directives and Three.js WebGL attribute offsets: compared, added or passed, never assigned or called.
    // Identifier names are left open because the minifier renames them on every build.
    source = source.replace(/#extension GL_ANGLE_(?:clip_cull_distance|multi_draw) : require/g, '')
      .replace(/layout\(location = 0\) out highp|location:[\w$]+\.getAttribLocation\(|[\w$]+(?:\[[\w$]+\])?\.location(?=>=0|\+[\w$]+\b|,[\w$]+\))/g, '');
    // The shadow mode, a dialog's open state read in a condition, a CSS class and one line of help text.
    source = source.replace(/\.attachShadow\(\{mode:"open"\}\)|edit-open\b|at a chosen location\.|[\w$]+\.open(?=\|\||&&)/g, '');
  }
  assert.equal(/\b(?:require|location|open)\b|https?:\/\//i.test(source), false, 'navigation, dependency or URL');
}

test('viewer and bridge have no runtime imports, storage, service clients or HTML injection', () => {
  const viewer = script('-viewer.js');
  assert.equal(createHash('sha256').update(viewer).digest('hex'),
    'f899ffdb94ed349251987edde2e8279f8a5b8742168a7fe2a309da5780e0c213');
  checkBoundary(viewer, true);
  checkBoundary(script('-receiver.js'));
});

test('inert graphics and UI exceptions do not allow service calls or navigation', () => {
  for (const operation of ['window.open(url)', 'open(url)', 'location = x', 'self.location.href',
    'require("x")', 'fetch(url)', 'localStorage.getItem(x)', 'el.innerHTML = text',
    'https://example.invalid', 'img.src="http://www.w3.org/2000/svg"', 'x.location=y', 'top.location.assign(y)',
    'w.open(y)', 'w.open&&w.open(y)', 'location.href=y', 'eval(x)', 'new Function(x)', 'new Worker(x)']) {
    assert.throws(() => checkBoundary(operation, true), assert.AssertionError);
  }
  assert.throws(() => checkBoundary('document.createElementNS("http://www.w3.org/2000/svg","svg")'), assert.AssertionError);
});

test('the static frame shell includes only local viewer assets and permits scripts alone', () => {
  const host = script('.mjs');
  assert.match(host, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.doesNotMatch(host, /allow-same-origin|allow-popups|allow-forms|allow-top-navigation/);
  const shell = host.match(/const shell = `([^`]+)`/)[1];
  assert.doesNotMatch(shell, /\$\{|https?:\/\//);
  assert.match(shell, /default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'/);
  assert.deepEqual([...shell.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]),
    ['../assets/digital-me-viewer.css', '../js/digital-me-viewer.js', '../js/digital-me-receiver.js']);
});
