import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const site = join(root, 'site');
const NOTICE = 'A template, not medical advice. Please enter test data only. Your data stays in your own Google account.';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://accounts.google.com; frame-src https://accounts.google.com; base-uri 'none'; form-action 'none'";
const NEW_PAGES = ['index.html', 'check/index.html', 'demo/index.html', 'how-it-works/index.html', 'privacy/index.html', 'terms/index.html'];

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

test('the new pages carry the Content-Security-Policy meta, and their own og:url and canonical', () => {
  for (const p of NEW_PAGES) {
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
