import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Appdata v0.2.0. Pin the release manifest's six module hashes so this test
// runs offline without fetching or trusting a replacement manifest at runtime.
// https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/b75ea5005745bb2b794f1e75c6aa0cc2471ac4d2/site/api/v0/v0.2/v0.2.0/manifest.json
const hashes = {
  'appdata.mjs': '39efcb4cd0aa03add38d8286060cba4578fd5cc29e3ebb45ae3af68c7316090a',
  'errors.mjs': '0248f58791671ae17d3bad72caa402b50cf57b4749fa52d65da44817eb74eb51',
  'index.mjs': '95613a6878e0ff84b303cfcb44d72f84b0258332378d2b230f6b601a5ce6dabb',
  'keystore.mjs': 'a6e2c43dade94cde69ba3db67b97ecd748ed0973e59bbd4b7f3dbb800f7a61a0',
  'sheets.mjs': '1e57d662e4f2f552ae0c3284ddfc6c181a1ac5de28a6f5d106ede583357ec27f',
  'token.mjs': '3a6cab1267e7d4102fa5589247f555573ab6687a1325d70f12b029cf5acd467e',
};

test('H14: all six G17 modules match the pinned v0.2.0 release byte for byte', () => {
  const folder = new URL('../site/vendor/g17/v0.2.0/', import.meta.url);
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
