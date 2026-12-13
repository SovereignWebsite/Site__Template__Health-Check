// The visit's left column remembers two layout preferences only, and a bad or missing value falls back safely.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPrefs, LAYOUT_KEY, NAV_MIN, NAV_MAX, NAV_DEFAULT } from '../site/js/visit-layout.mjs';

const store = value => ({ getItem: key => (key === LAYOUT_KEY ? value : null) });

test('layout preferences: defaults, clamping and corrupt values', () => {
  assert.deepEqual(readPrefs(store(null)), { collapsed: false, width: NAV_DEFAULT });
  assert.deepEqual(readPrefs(null), { collapsed: false, width: NAV_DEFAULT });
  assert.deepEqual(readPrefs(store('{"collapsed":true,"width":300}')), { collapsed: true, width: 300 });
  assert.equal(readPrefs(store('{"width":5}')).width, NAV_MIN);
  assert.equal(readPrefs(store('{"width":9999}')).width, NAV_MAX);
  assert.deepEqual(readPrefs(store('not json')), { collapsed: false, width: NAV_DEFAULT });
  assert.deepEqual(readPrefs(store('{"collapsed":"yes","width":"wide"}')), { collapsed: false, width: NAV_DEFAULT });
  assert.deepEqual(readPrefs({ getItem() { throw Error('blocked'); } }), { collapsed: false, width: NAV_DEFAULT });
});
