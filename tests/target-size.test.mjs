// The version bar's links (written by the build above every page) are at least 24px high on the pages that use
// policy.css, so they pass WCAG 2.2 target size (2.5.8) on a phone (R11-04, found at 390px on /start/, /admin/, /agents/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('policy.css gives the version bar links a 24px target, clear of the Sovereign Website credit', () => {
  const css = readFileSync(new URL('../site/policy/policy.css', import.meta.url), 'utf8');
  assert.match(css, /\.sws-top a\{display:inline-block;min-height:24px;line-height:24px\}/);
  // The Sovereign Website credit (top right, absolute) moves below the bar instead of covering its link.
  assert.match(css, /\.sws-top~\.family-credit\{--family-top:2\.35rem\}/);
});
