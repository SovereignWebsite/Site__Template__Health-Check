// The slide decks (site/presentations/): each deck page exists, carries its link preview tags, shares deck.css and
// deck.js, and the stylesheet prints one slide per A4 landscape page with animations off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../site/presentations/', import.meta.url));
const DECKS = ['sovereign-health-check', 'patient-journey', 'doctor-and-data'];
const TAGS = ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name', 'og:locale', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
const meta = (h, k) => h.match(new RegExp(`<meta\\s+(?:property|name)="${k.replace(/[.:]/g, '\\$&')}"\\s+content="([^"]*)"`))?.[1];

test('each deck page exists with its link preview tags and the shared deck files', () => {
  for (const slug of DECKS) {
    const f = `${dir}${slug}/index.html`;
    assert.ok(existsSync(f), `${slug} exists`);
    const h = readFileSync(f, 'utf8');
    for (const k of TAGS) assert.ok(meta(h, k), `${slug}: ${k}`);
    assert.equal(meta(h, 'og:url'), `https://health-check.template.sovereignweb.site/presentations/${slug}/`);
    assert.match(h, /<link rel="stylesheet" href="\.\.\/deck\.css">/);
    assert.match(h, /<script src="\.\.\/deck\.js" defer><\/script>/);
    assert.match(h, /script-src 'self'; style-src 'self'/);
    assert.match(h, /id="hc-credit"/, `${slug}: the meter`);
    assert.doesNotMatch(h, /\sstyle="/, `${slug}: no inline style (the CSP allows none)`);
    const slides = h.match(/<section class="slide/g) || [];
    const notes = h.match(/<aside class="notes"/g) || [];
    assert.ok(slides.length >= 8, `${slug}: ${slides.length} slides`);
    assert.equal(notes.length, slides.length, `${slug}: a narration note on every slide`);
    for (const [, src] of h.matchAll(/<img src="\.\.\/(img\/[^"]+)"/g)) {
      assert.ok(existsSync(dir + src), `${slug}: ${src} exists`);
      assert.ok(statSync(dir + src).size < 400 * 1024, `${src} is under 400 KB`);
    }
  }
});

test('the list of decks links each deck and explains printing to PDF', () => {
  const h = readFileSync(`${dir}index.html`, 'utf8');
  for (const k of TAGS) assert.ok(meta(h, k), `index: ${k}`);
  for (const slug of DECKS) assert.match(h, new RegExp(`href="${slug}/"`));
  assert.match(h, /Print or save as PDF/);
});

test('deck.css has a print stylesheet: A4 landscape, one slide per page, no controls, no animation', () => {
  const css = readFileSync(`${dir}deck.css`, 'utf8');
  assert.match(css, /@page\s*{\s*size:\s*A4 landscape/);
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /break-after:\s*page/);
  assert.match(print, /\.deck-bar[^{]*{\s*display:\s*none/);
  assert.match(print, /animation:\s*none !important/);
  assert.match(css, /prefers-reduced-motion:\s*no-preference/);
});

test('home and admin link to the presentations', () => {
  const site = fileURLToPath(new URL('../site/', import.meta.url));
  assert.match(readFileSync(`${site}index.html`, 'utf8'), /href="presentations\/"/);
  assert.match(readFileSync(`${site}admin/index.html`, 'utf8'), /href="\.\.\/presentations\/"/);
});

test('R11-03: seven steps fit on the title slide: four to a row in a split slide, on screen and in print', () => {
  const css = readFileSync(`${dir}deck.css`, 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  const screen = css.slice(0, css.indexOf('@media print'));
  assert.match(screen, /\.slide\.split \.flow li\s*{\s*flex-basis:\s*6\.5rem/);
  assert.match(print, /\.slide\.split \.flow li\s*{\s*flex-basis:\s*6\.5rem/);
});
