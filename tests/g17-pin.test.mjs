import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Appdata v0.1.1. Pin the release manifest's six module hashes so this test
// runs offline without fetching or trusting a replacement manifest at runtime.
// https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/0367c5c23f321c7822f7ec3a2b43a21a90df94ce/site/api/v0/v0.1/v0.1.1/manifest.json
const hashes = {
  'appdata.mjs': '39efcb4cd0aa03add38d8286060cba4578fd5cc29e3ebb45ae3af68c7316090a',
  'errors.mjs': '0248f58791671ae17d3bad72caa402b50cf57b4749fa52d65da44817eb74eb51',
  'index.mjs': '33b600bc0c8ce90780832340e4cbf0080edca7a4f99a952378e9e707081f6a1f',
  'keystore.mjs': 'feba1124259b160acdcc47f3b6793f1a3a422362df303267ff14497dedfe2294',
  'sheets.mjs': '1e57d662e4f2f552ae0c3284ddfc6c181a1ac5de28a6f5d106ede583357ec27f',
  'token.mjs': 'a489018768713d0a7ba0c2e803be8abbc96dd2ad219c672f63fc5e0a60be2d25',
};

test('H14: all six G17 modules match the pinned v0.1.1 release byte for byte', () => {
  const folder = new URL('../site/vendor/g17/v0.1.1/', import.meta.url);
  assert.deepEqual(readdirSync(folder).filter(name => name.endsWith('.mjs')).sort(), Object.keys(hashes).sort());
  for (const [name, expected] of Object.entries(hashes)) {
    const bytes = readFileSync(new URL(name, folder));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, name);
  }
});

import { verifyRelease, preloadRelease } from '../site/js/verify-release.mjs';

const local = (change = null) => async url => {
  const bytes = readFileSync(url);
  if (change && url.pathname.endsWith(change)) bytes[10] ^= 1;
  return new Response(bytes);
};

test('H14: a changed manifest, module or release note stops the page loader', async () => {
  const files = await verifyRelease(local());
  assert.equal(files.length, 9);
  for (const path of ['manifest.json', ...files.map(f => f.path)]) {
    await assert.rejects(verifyRelease(local(path)), /verify the Google library/);
  }
  const page = readFileSync(new URL('../site/js/visit-page.mjs', import.meta.url), 'utf8');
  assert.match(page, /await verifyRelease\(\)[\s\S]*await preloadRelease[\s\S]*await import\('\.\/visit\.mjs'\)/);
  assert.doesNotMatch(page, /from ['"][^'"]*(?:visit\.mjs|drive-store|vendor)/);
});

test('H14: module preloads include SRI in dependency order and abort on error', async () => {
  const files = await verifyRelease(local());
  const seen = [];
  const doc = { createElement: () => ({ relList: { supports: () => true } }), head: {
    append(link) {
      assert.equal(link.rel, 'modulepreload');
      const path = new URL(link.href).pathname.split('/').pop();
      assert.equal(link.integrity, files.find(f => f.path === path).integrity);
      seen.push(path);
      link.onload();
    },
  } };
  await preloadRelease(doc, files);
  assert.deepEqual(seen, ['errors.mjs', 'keystore.mjs', 'appdata.mjs', 'token.mjs', 'sheets.mjs', 'index.mjs']);
  doc.head.append = link => link.onerror(Error('Integrity failed'));
  await assert.rejects(preloadRelease(doc, files), /Integrity failed/);
});
