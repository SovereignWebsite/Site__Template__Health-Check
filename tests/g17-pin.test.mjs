import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Appdata v0.8.0. Pin the release manifest's eight module hashes so this test
// runs offline without fetching or trusting a replacement manifest at runtime.
// https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/ab6105ca4dce5ef8861bf4b3015851a5c3ca3c65/site/api/v0/v0.8/v0.8.0/manifest.json
const hashes = {
  'appdata.mjs': '39efcb4cd0aa03add38d8286060cba4578fd5cc29e3ebb45ae3af68c7316090a',
  'errors.mjs': 'd3bb0299a8c09cc27235ba64e4642d949cb6795c3c714b580d6bc92844db117a',
  'gmail.mjs': '876b50c9c9f9992179c7ddeec6c674956f24dc73b8e1969c5774296f4f834b52',
  'identity.mjs': '1d077f84035368bdc2a3f65c35bd063736b87ec04bd693899e238dc0b8b3e926',
  'index.mjs': '8e1f50d4e8494646e43d9711b49cd3e215af3b423133afd62c24c691b51b15d1',
  'keystore.mjs': 'a6e2c43dade94cde69ba3db67b97ecd748ed0973e59bbd4b7f3dbb800f7a61a0',
  'sheets.mjs': '1e57d662e4f2f552ae0c3284ddfc6c181a1ac5de28a6f5d106ede583357ec27f',
  'token.mjs': '6bf68272738e238d52e022595796f9646d64a8672e8f968c9d49dfedebb0156d',
};

test('H14: all eight G17 modules match the pinned v0.8.0 release byte for byte', () => {
  const folder = new URL('../site/vendor/g17/v0.8.0/', import.meta.url);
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
  assert.equal(files.length, 11);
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
  assert.deepEqual(seen, ['errors.mjs', 'keystore.mjs', 'appdata.mjs', 'token.mjs', 'sheets.mjs', 'gmail.mjs', 'identity.mjs', 'index.mjs']);
  doc.head.append = link => link.onerror(Error('Integrity failed'));
  await assert.rejects(preloadRelease(doc, files), /Integrity failed/);
});

// Round 1, R1-12: a sceptic saw the rehearsal fetch gmail.mjs. It must: index.mjs imports it, so it is verified too.
test('R1-12: every module G17 index.mjs imports is in the release check and the preloads, and the site never uses Gmail', () => {
  const read = rel => readFileSync(new URL('../site/' + rel, import.meta.url), 'utf8');
  const imported = [...read('vendor/g17/v0.8.0/index.mjs').matchAll(/from '\.\/([\w-]+)\.mjs'/g)].map(m => m[1]);
  assert.ok(imported.includes('gmail') && imported.includes('identity'));
  const { files } = JSON.parse(read('vendor/g17/v0.8.0/manifest.json'));
  const loader = read('js/verify-release.mjs');
  const preloads = loader.match(/for \(const name of \[([^\]]+)\]\)/)[1].match(/'([\w-]+)'/g).map(s => s.slice(1, -1));
  for (const name of [...imported, 'index']) {
    assert.ok(files.some(f => f.path === name + '.mjs'), name + ' is in the manifest the loader checks');
    assert.ok(preloads.includes(name), name + ' is preloaded with its integrity');
  }
  assert.match(read('js/store.mjs'), /from '\.\.\/vendor\/g17\/v0\.8\.0\/index\.mjs'/);
  assert.match(loader, /R1-12/);
  for (const rel of ['js/store.mjs', 'js/drive-store.mjs', 'js/visit.mjs', 'js/check-page.mjs', 'js/gis.mjs']) {
    assert.doesNotMatch(read(rel), /createGmail|GMAIL_SCOPES|gmail\.(?:readonly|send|modify)/, rel);
  }
});
