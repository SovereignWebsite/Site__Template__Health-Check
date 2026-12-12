import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const script = name => readFileSync(new URL('../site/js/digital-me' + name, import.meta.url), 'utf8');

test('viewer and bridge have no dependencies, storage, service clients or HTML injection', () => {
  for (const source of [script('-viewer.js'), script('-receiver.js')]) {
    assert.doesNotMatch(source, /\b(?:import|require|fetch|sendBeacon|WebSocket|XMLHttpRequest|EventSource|localStorage|sessionStorage|indexedDB|caches|cookie|google|crypto|innerHTML|outerHTML|insertAdjacentHTML|location|open)\b/i);
    assert.doesNotMatch(source, /https?:\/\//);
  }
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
