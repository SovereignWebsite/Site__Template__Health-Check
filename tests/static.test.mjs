import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const site = join(root, 'site');
const NOTICE = 'A template, not medical advice. Please enter test data only. Your data stays in your own Google account.';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://accounts.google.com; frame-src https://accounts.google.com; base-uri 'none'; form-action 'none'";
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

test('no page loads a script from another host', () => {
  for (const f of walk(site).filter((x) => x.endsWith('.html'))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/<script\b[^>]*>/gi)) assert.ok(!/src=["']?(https?:)?\/\//i.test(m[0]), `${f}: ${m[0]}`);
  }
});

test('every HTML page carries the notice', () => {
  for (const f of walk(site).filter((x) => x.endsWith('.html'))) assert.ok(readFileSync(f, 'utf8').includes(NOTICE), f);
});

test('the new and seeded pages carry the Content-Security-Policy meta, and their own og:url and canonical', () => {
  for (const p of [...NEW_PAGES, ...SEEDED_PAGES]) {
    const s = readFileSync(join(site, p), 'utf8');
    assert.ok(s.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`), `${p}: CSP`);
    const url = `https://sovereignwebsite.github.io/Site__Template__Health-Check/${p.replace(/index\.html$/, '')}`;
    assert.ok(s.includes(`<meta property="og:url" content="${url}">`), `${p}: og:url`);
    assert.ok(s.includes(`<link rel="canonical" href="${url}">`), `${p}: canonical`);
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
    assert.match(s, /<meta http-equiv="Content-Security-Policy" content="[^"]*style-src 'self';/, `${f}: CSP style-src 'self'`);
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
