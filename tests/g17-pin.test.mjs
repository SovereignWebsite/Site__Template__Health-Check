import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Appdata v0.9.0. Pin the release manifest's nine module hashes so this test
// runs offline without fetching or trusting a replacement manifest at runtime.
// https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/2113e245bc0e09f351b48a34ee277ced3ce01265/site/api/v0/v0.9/v0.9.0/manifest.json
const hashes = {
  'appdata.mjs': '39efcb4cd0aa03add38d8286060cba4578fd5cc29e3ebb45ae3af68c7316090a',
  'errors.mjs': 'd3bb0299a8c09cc27235ba64e4642d949cb6795c3c714b580d6bc92844db117a',
  'gmail.mjs': '876b50c9c9f9992179c7ddeec6c674956f24dc73b8e1969c5774296f4f834b52',
  'identity.mjs': '1d077f84035368bdc2a3f65c35bd063736b87ec04bd693899e238dc0b8b3e926',
  'index.mjs': '82a639785b122d7be4acb49fca3d3a690396ecfaf396551ec72c76e419d3e639',
  'keystore.mjs': 'a6e2c43dade94cde69ba3db67b97ecd748ed0973e59bbd4b7f3dbb800f7a61a0',
  'sheets.mjs': '1e57d662e4f2f552ae0c3284ddfc6c181a1ac5de28a6f5d106ede583357ec27f',
  'tabseal.mjs': 'e43c3f0d9570e9caf521922fc5d4b61d7058b0d5d009d876948ed0014c320c07',
  'token.mjs': '2deadcdd5d734bb850d8aacfa9cfe2302a48b2a0b26b7e788aa12789145c752f',
};

// The vendored copy, and each API version's own copy (site/api/v0/v0.1/g17/v0.9.0/, ..., and latest), which its
// modules import relatively so a pinned API folder needs nothing outside it.
const copies = ['vendor/g17/v0.9.0/', 'api/latest/g17/v0.9.0/', ...readdirSync(new URL('../site/api/v0/', import.meta.url)).map(v => `api/v0/${v}/g17/v0.9.0/`)];
test('H14: all nine G17 modules match the pinned v0.9.0 release byte for byte, in the vendor folder and every API version', () => {
  assert.ok(copies.length >= 3);
  for (const copy of copies) {
    const folder = new URL('../site/' + copy, import.meta.url);
    assert.deepEqual(readdirSync(folder).filter(name => name.endsWith('.mjs')).sort(), Object.keys(hashes).sort(), copy);
    for (const [name, expected] of Object.entries(hashes)) {
      const bytes = readFileSync(new URL(name, folder));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, copy + name);
    }
    assert.ok(readFileSync(new URL('manifest.json', folder)).equals(readFileSync(new URL('../site/vendor/g17/v0.9.0/manifest.json', import.meta.url))), copy + 'manifest.json');
  }
});

import { verifyRelease, preloadRelease } from '../site/api/latest/verify-release.mjs';

const local = (change = null) => async url => {
  const bytes = readFileSync(url);
  if (change && url.pathname.endsWith(change)) bytes[10] ^= 1;
  return new Response(bytes);
};

test('H14: a changed manifest, module or release note stops the page loader', async () => {
  const files = await verifyRelease(local());
  assert.equal(files.length, 12);
  for (const path of ['manifest.json', ...files.map(f => f.path)]) {
    await assert.rejects(verifyRelease(local(path)), /verify the Google library/);
  }
  const page = readFileSync(new URL('../site/js/visit-page.mjs', import.meta.url), 'utf8');
  assert.match(page, /await verifyRelease\(\)[\s\S]*await preloadRelease[\s\S]*await import\((?:\/\* preload \*\/ )?'\.\/visit\.mjs'\)/);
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
  assert.deepEqual(seen, ['errors.mjs', 'keystore.mjs', 'appdata.mjs', 'tabseal.mjs', 'token.mjs', 'sheets.mjs', 'gmail.mjs', 'identity.mjs', 'index.mjs']);
  doc.head.append = link => link.onerror(Error('Integrity failed'));
  await assert.rejects(preloadRelease(doc, files), /Integrity failed/);
});

// Round 1, R1-12: a sceptic saw the rehearsal fetch gmail.mjs. It must: index.mjs imports it, so it is verified too.
test('R1-12: every module G17 index.mjs imports is in the release check and the preloads, and the site never uses Gmail', () => {
  const read = rel => readFileSync(new URL('../site/' + rel, import.meta.url), 'utf8');
  const imported = [...read('vendor/g17/v0.9.0/index.mjs').matchAll(/from '\.\/([\w-]+)\.mjs'/g)].map(m => m[1]);
  assert.ok(imported.includes('gmail') && imported.includes('identity'));
  const { files } = JSON.parse(read('vendor/g17/v0.9.0/manifest.json'));
  const loader = read('api/latest/verify-release.mjs');
  const preloads = loader.match(/for \(const name of \[([^\]]+)\]\)/)[1].match(/'([\w-]+)'/g).map(s => s.slice(1, -1));
  for (const name of [...imported, 'index']) {
    assert.ok(files.some(f => f.path === name + '.mjs'), name + ' is in the manifest the loader checks');
    assert.ok(preloads.includes(name), name + ' is preloaded with its integrity');
  }
  assert.match(read('api/latest/store.mjs'), /from '\.\/g17\/v0\.9\.0\/index\.mjs'/);
  assert.match(loader, /R1-12/);
  for (const rel of ['api/latest/store.mjs', 'api/latest/drive-store.mjs', 'js/visit.mjs', 'js/check-page.mjs', 'api/latest/gis.mjs']) {
    assert.doesNotMatch(read(rel), /createGmail|GMAIL_SCOPES|gmail\.(?:readonly|send|modify)/, rel);
  }
});
