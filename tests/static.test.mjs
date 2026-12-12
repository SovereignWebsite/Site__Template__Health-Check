import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const site = join(root, 'site');
const NOTICE = 'A template, not medical advice. Please enter test data only. Your data stays in your own Google account.';
const TEST_NOTICE = 'A template, not medical advice. Please enter test data only. Share only with a test account you control.';
const GOOGLE = 'google/index.html';
const REHEARSAL = 'visit/index.html';
const TEST_NOTICE_PAGES = new Set(['index.html', 'how-it-works/index.html', 'privacy/index.html', 'terms/index.html', GOOGLE, REHEARSAL].map(p => join(site, p)));
const GIS = 'https://accounts.google.com/gsi/client';
const GIS_STYLE = 'https://accounts.google.com/gsi/style';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://accounts.google.com; frame-src https://accounts.google.com; base-uri 'none'; form-action 'none'";
const GOOGLE_CSP = `default-src 'none'; script-src 'self' ${GIS}; style-src 'self' ${GIS_STYLE}; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://accounts.google.com/gsi/ https://openidconnect.googleapis.com https://gmail.googleapis.com; frame-src https://accounts.google.com/gsi/; base-uri 'none'; form-action 'none'; object-src 'none'`;
const REHEARSAL_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const NEW_PAGES = ['index.html', 'check/index.html', 'demo/index.html', 'how-it-works/index.html', 'privacy/index.html', 'terms/index.html'];
const SEEDED_PAGES = ['start/index.html', 'agents/index.html', 'admin/index.html', 'policy/index.html'];
const htmlFiles = () => walk(site).filter((x) => x.endsWith('.html'));

test('site/js uses no browser storage, cookies, eval or remote scripts', () => {
  const banned = [/\blocalStorage\b/, /\bsessionStorage\b/, /\bindexedDB\b/i, /document\s*\.\s*cookie/, /\bcookieStore\b/, /\beval\s*\(/, /\bnew\s+Function\s*\(/,
    /import\s*\(\s*['"`]https?:/, /from\s+['"]https?:/, /createElement\(\s*['"]script['"]\s*\)/, /\.src\s*=\s*['"`]https?:/, /<script[^>]+src=["']?https?:/i];
  const files = walk(join(site, 'js'));
  assert.ok(files.length >= 6);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    for (const re of banned) assert.ok(!re.test(s), `${f}: ${re}`);
  }
});

test('only the Google test page loads the Google Identity Services script, exactly once', () => {
  for (const f of htmlFiles()) {
    const tags = readFileSync(f, 'utf8').match(/<script\b[^>]*>/gi) ?? [];
    const external = tags.filter(tag => /\bsrc\s*=\s*["']?\s*(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(tag));
    assert.deepEqual(external, f === join(site, GOOGLE) ? [`<script src="${GIS}" async defer>`] : [], f);
  }
});

test('every HTML page carries the exact notice for its route', () => {
  for (const f of htmlFiles()) {
    const notice = TEST_NOTICE_PAGES.has(f) ? TEST_NOTICE : NOTICE;
    assert.ok(readFileSync(f, 'utf8').includes(notice), f);
  }
});

test('the new and seeded pages carry the Content-Security-Policy meta, and their own og:url and canonical', () => {
  for (const p of [...NEW_PAGES, ...SEEDED_PAGES, REHEARSAL, GOOGLE]) {
    const s = readFileSync(join(site, p), 'utf8');
    const policy = p === GOOGLE ? GOOGLE_CSP : p === REHEARSAL ? REHEARSAL_CSP : CSP;
    assert.deepEqual(s.match(/<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi),
      [`<meta http-equiv="Content-Security-Policy" content="${policy}">`], `${p}: CSP`);
    const url = `https://health-check.template.sovereignweb.site/${p.replace(/index\.html$/, '')}`;
    assert.ok(s.includes(`<meta property="og:url" content="${url}">`), `${p}: og:url`);
    assert.ok(s.includes(`<link rel="canonical" href="${url}">`), `${p}: canonical`);
  }
});

test('the rehearsal loads local assets and explicitly selects the offline visit', () => {
  const offline = readFileSync(join(site, REHEARSAL), 'utf8');
  const live = readFileSync(join(site, GOOGLE), 'utf8');
  assert.match(offline, /<body data-mode="rehearsal">/);
  assert.match(live, /<body data-mode="google">/);
  assert.deepEqual(offline.match(/<script\b[^>]*>/gi), ['<script type="module" src="../js/visit-page.mjs">']);
  assert.ok(live.includes('<script type="module" src="../js/visit-page.mjs">'));
  assert.doesNotMatch(offline, /accounts\.google\.com|googleapis\.com|<iframe\b/i);
  for (const [tag] of offline.matchAll(/<(?:link|img|source|video|audio|object|embed)\b[^>]*>/gi)) {
    if (/\brel="canonical"/i.test(tag)) continue;
    assert.doesNotMatch(tag, /(?:src|href|data|srcset)\s*=\s*["']?\s*(?:https?:|\/\/)/i);
  }
});

test('no em dash anywhere in the site, the tests or the README', () => {
  const files = [...walk(site), ...walk(join(root, 'tests')), join(root, 'README.md')].filter((f) => /\.(html|mjs|js|json|css|md|txt)$/.test(f));
  for (const f of files) assert.ok(!readFileSync(f, 'utf8').includes(String.fromCharCode(0x2014)), f);
});

test('HC-3 / H7: no page allows unsafe-inline, has a style element or a style attribute', () => {
  const files = htmlFiles();
  assert.ok(files.length >= 10);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!s.includes('unsafe-inline'), `${f}: unsafe-inline`);
    assert.ok(!/<style\b/i.test(s), `${f}: <style>`);
    assert.ok(!/<[^>]*\sstyle\s*=/i.test(s), `${f}: style attribute`);
    if (f === join(site, GOOGLE)) {
      assert.ok(s.includes(`<meta http-equiv="Content-Security-Policy" content="${GOOGLE_CSP}">`), `${f}: GIS stylesheet only`);
    } else {
      assert.match(s, /<meta http-equiv="Content-Security-Policy" content="[^"]*style-src 'self';/, `${f}: CSP style-src 'self'`);
    }
  }
  for (const f of walk(join(site, 'js'))) assert.ok(!/setAttribute\(\s*['"]style['"]|\.style\.cssText|innerHTML/.test(readFileSync(f, 'utf8')), f);
});

test('the family credit styles live in a stylesheet every seeded page links', () => {
  const css = readFileSync(join(site, 'policy/policy.css'), 'utf8');
  for (const rule of ['.family-credit{', '.family-credit summary{', '.family-credit ul{', '[data-family-credit="off"] .family-credit{display:none}', '.notice{', '.links{']) assert.ok(css.includes(rule), rule);
  for (const p of ['index.html', ...SEEDED_PAGES]) {
    const s = readFileSync(join(site, p), 'utf8');
    const up = '../'.repeat(p.split('/').length - 1);
    assert.ok(s.includes(`<link rel="stylesheet" href="${up}policy/policy.css">`), `${p}: links policy.css`);
  }
});

test('no root-absolute links: every href and src is relative or an external https link', () => {
  for (const f of htmlFiles()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\s(?:href|src)="([^"]*)"/gi)) {
      const v = m[1];
      assert.ok(!v.startsWith('/'), `${f}: root-absolute or protocol-relative ${v}`);
      if (/^[a-z][a-z0-9+.-]*:/i.test(v)) assert.match(v, /^(https:|mailto:)/, `${f}: ${v}`);
    }
  }
});
