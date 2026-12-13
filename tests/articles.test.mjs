// The articles (site/articles/): each presentation written out as prose. Each page exists with its link preview tags,
// wears the home page masthead and footer, reuses the deck's screenshots (which exist, with alt text and captions),
// links to its deck, and keeps the decks' honesty notes: a rehearsal with fictional data, and step 7 only in part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const read = p => readFileSync(site + p, 'utf8');
const SLUGS = ['sovereign-health-check', 'patient-journey', 'doctor-and-data'];
const TAGS = ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name', 'og:locale', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
const meta = (h, k) => h.match(new RegExp(`<meta\\s+(?:property|name)="${k.replace(/[.:]/g, '\\$&')}"\\s+content="([^"]*)"`))?.[1];
// Links are written from each page's folder; aria-current marks the page itself. Neither changes the masthead or footer.
const norm = s => s.replace(/ aria-current="page"/g, '').replace(/data-page="[\w-]+"/, '').replace(/(href|src)="(?:\.\.\/)+/g, '$1="').replace(/href="\.\/"/g, 'href=""');
const part = (s, re) => s.match(re)?.[0] ?? '';
const MAST = /<header class="mast">[\s\S]*?<\/header>/, FOOT = /<footer class="site-foot">[\s\S]*?<\/footer>/;
const home = read('index.html');

test('the list of articles: each article with title, summary, thumbnail, date and its deck', () => {
  const h = read('articles/index.html');
  for (const k of TAGS) assert.ok(meta(h, k), `index: ${k}`);
  assert.equal(meta(h, 'og:url'), 'https://health-check.template.sovereignweb.site/articles/');
  const cards = h.match(/<li class="article-card">[\s\S]*?<\/li>/g) || [];
  assert.equal(cards.length, SLUGS.length);
  const decks = cards.map(c => c.match(/>(See [^<]+ as a presentation)</)[1]);
  assert.equal(new Set(decks).size, SLUGS.length, 'three different deck link names');
  SLUGS.forEach((slug, i) => {
    const c = cards[i];
    assert.match(c, new RegExp(`<a href="${slug}/">`), `${slug}: link`);
    assert.match(c, /<span class="article-title">[^<]+<\/span>/, `${slug}: title`);
    assert.match(c, /<\/a><p>[^<]{20,}<\/p>/, `${slug}: summary`);
    assert.match(c, /<time datetime="2026-12-13">13 December 2026<\/time>/, `${slug}: date`);
    assert.match(c, new RegExp(`href="\\.\\./presentations/${slug}/"`), `${slug}: deck`);
    // Each deck link names its own deck, from the card's title, so a list of links tells the three apart (R11-05).
    const title = c.match(/<span class="article-title">([^<]+)<\/span>/)[1];
    assert.ok(c.includes(`<a href="../presentations/${slug}/">See ${title.replace(/^The /, 'the ')} as a presentation</a>`), `${slug}: deck link names its deck`);
    // The thumbnail is decorative (alt=""), so the card's link is named by its title alone.
    const [, src] = c.match(/<img src="\.\.\/(presentations\/img\/[^"]+)" alt=""/);
    assert.ok(existsSync(site + src), `${slug}: thumbnail ${src}`);
  });
});

test('each article: link preview tags, masthead, footer, figures that exist, and a link to its deck', () => {
  for (const slug of SLUGS) {
    const h = read(`articles/${slug}/index.html`);
    for (const k of TAGS) assert.ok(meta(h, k), `${slug}: ${k}`);
    assert.equal(meta(h, 'og:url'), `https://health-check.template.sovereignweb.site/articles/${slug}/`);
    assert.equal(norm(part(h, MAST)), norm(part(home, MAST)), `${slug}: masthead`);
    assert.equal(norm(part(h, FOOT)), norm(part(home, FOOT)), `${slug}: footer`);
    assert.match(h, new RegExp(`<div id="hc-credit" data-page="articles-${slug}"></div>`), `${slug}: the meter`);
    assert.match(h, /<p class="notice-line">A template, not medical advice\. Please enter test data only\. Share only with a test account you control\.<\/p>/);
    assert.ok(h.includes('<link rel="stylesheet" href="../../assets/doc.css">'), `${slug}: doc.css`);
    assert.equal(h.match(/<h1\b/g).length, 1, `${slug}: one h1`);
    assert.ok((h.match(/<h2 id="/g) || []).length >= 8, `${slug}: a heading per section`);
    assert.ok(h.includes(`<a class="deck-link" href="../../presentations/${slug}/">See it as a presentation</a>`), `${slug}: deck link`);
    const deck = readFileSync(`${site}presentations/${slug}/index.html`, 'utf8');
    assert.ok(deck.includes(`href="../../articles/${slug}/"`), `${slug}: the deck links back`);
    const figs = h.match(/<figure\b[\s\S]*?<\/figure>/g) || [];
    assert.ok(figs.length >= 7, `${slug}: ${figs.length} figures`);
    for (const f of figs) {
      const [, src, alt] = f.match(/<img src="\.\.\/\.\.\/(presentations\/img\/[^"]+)" alt="([^"]+)"/);
      assert.ok(existsSync(site + src), `${slug}: ${src} exists`);
      assert.ok(alt.length > 10, `${slug}: ${src} alt text`);
      assert.match(f, /<figcaption>[^<]+<\/figcaption>/, `${slug}: ${src} caption`);
      assert.ok(deck.includes(`src="../img/${src.split('/').pop()}"`), `${slug}: ${src} is one of its deck's screenshots`);
    }
    // The decks' honesty notes.
    assert.match(h, /fictional sample answers/, `${slug}: fictional data`);
    assert.match(h, /Step 7 exists only in part/, `${slug}: step 7`);
    assert.match(h, /applies on the admin page only/, `${slug}: overrides`);
    assert.doesNotMatch(h, /Sovereignty Health|sponsor|go-to-market/i, `${slug}: nothing internal`);
    assert.doesNotMatch(h, /<ul class="lines">|class="slide/, `${slug}: prose, not slides`);
  }
});

test('home, the document pages and the presentations link to the articles', () => {
  for (const p of ['index.html', 'privacy/index.html', 'how-it-works/index.html', 'terms/index.html', 'demo/index.html'])
    assert.match(part(read(p), FOOT), /<li><a href="(?:\.\.\/)?articles\/"(?: aria-current="page")?>Articles<\/a><\/li>/, p);
  assert.match(read('presentations/index.html'), /href="\.\.\/articles\/"/);
});
