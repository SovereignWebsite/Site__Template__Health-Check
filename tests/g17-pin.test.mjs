import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Each G17 release the site carries. Pin each release manifest's nine module hashes (and the manifest's own sha256)
// so this test runs offline without fetching or trusting a replacement manifest at runtime.
// v0.9.0: https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/2113e245bc0e09f351b48a34ee277ced3ce01265/site/api/v0/v0.9/v0.9.0/manifest.json
// v0.10.0: https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/b9ef2d78cb45bb3e2779c1a3590da8fb902e5175/site/api/v0/v0.10/v0.10.0/manifest.json
// v0.11.0: https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/9a022cd954232db4ccc85256afc8a2caa86d15c7/site/api/v0/v0.11/v0.11.0/manifest.json
//          (the hashes below are the ones that manifest lists; only index.mjs and token.mjs differ from v0.10.0)
const same = {
  'appdata.mjs': '39efcb4cd0aa03add38d8286060cba4578fd5cc29e3ebb45ae3af68c7316090a',
  'errors.mjs': 'd3bb0299a8c09cc27235ba64e4642d949cb6795c3c714b580d6bc92844db117a',
  'gmail.mjs': '876b50c9c9f9992179c7ddeec6c674956f24dc73b8e1969c5774296f4f834b52',
  'identity.mjs': '1d077f84035368bdc2a3f65c35bd063736b87ec04bd693899e238dc0b8b3e926',
  'keystore.mjs': 'a6e2c43dade94cde69ba3db67b97ecd748ed0973e59bbd4b7f3dbb800f7a61a0',
  'sheets.mjs': '1e57d662e4f2f552ae0c3284ddfc6c181a1ac5de28a6f5d106ede583357ec27f',
  'tabseal.mjs': 'e43c3f0d9570e9caf521922fc5d4b61d7058b0d5d009d876948ed0014c320c07',
};
const releases = {
  'v0.9.0': {
    manifest: '4ba2a6798bfc194e69150b4f7b13c29fddfc796bd2551621ee10440f035c8bde',
    hashes: { ...same,
      'index.mjs': '82a639785b122d7be4acb49fca3d3a690396ecfaf396551ec72c76e419d3e639',
      'token.mjs': '2deadcdd5d734bb850d8aacfa9cfe2302a48b2a0b26b7e788aa12789145c752f' },
  },
  'v0.10.0': {
    manifest: '3552b35884a83ef60e21099efdb73aadfa38e193fee5fc8197b5d5d584e17d22',
    hashes: { ...same,
      'index.mjs': 'ff1f5f6e16a509cc7cb4b2416a808ecabba0c6147a5e9b0a5a8c4016db2658de',
      'token.mjs': 'c4b5d383cde7ed6a952790ca9d185c86a420b924c143383677da75228037e4b0' },
  },
  'v0.11.0': {
    manifest: 'c029d0f1f454f5e01cc9587c67624791a80a8caa2195e43f5d05532b7693d777',
    hashes: { ...same,
      'index.mjs': 'abb550a93e0bc6b4e6890562616ab756a1635a4eb012b076b15833729adce505',
      'token.mjs': '0bf6b6bb8458fed8b3be71a999583a10f7b6b65d57398c553aa6d907d5f1680f' },
  },
};

// The vendored copies, and each API version's own copy (site/api/v0/v0.1/g17/v0.9.0/, ..., v0.3/g17/v0.10.0/, and
// latest), which its modules import relatively so a pinned API folder needs nothing outside it. API v0.1 and v0.2
// keep v0.9.0; v0.3 to v0.6 keep v0.10.0; v0.7 (and so latest) carries v0.11.0 only.
const apiDirs = ['api/latest', ...readdirSync(new URL('../site/api/v0/', import.meta.url)).map(v => `api/v0/${v}`)];
const copies = [
  ...Object.keys(releases).map(r => [r, `vendor/g17/${r}/`]),
  ...apiDirs.flatMap(d => readdirSync(new URL(`../site/${d}/g17/`, import.meta.url)).map(r => [r, `${d}/g17/${r}/`])),
];
test('H14: all nine G17 modules match their pinned release byte for byte, in the vendor folder and every API version', () => {
  assert.ok(copies.length >= 6);
  for (const [release, copy] of copies) {
    const { hashes, manifest } = releases[release] ?? assert.fail(`${copy}: not a pinned G17 release`);
    const folder = new URL('../site/' + copy, import.meta.url);
    assert.deepEqual(readdirSync(folder).filter(name => name.endsWith('.mjs')).sort(), Object.keys(hashes).sort(), copy);
    for (const [name, expected] of Object.entries(hashes)) {
      const bytes = readFileSync(new URL(name, folder));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, copy + name);
    }
    const raw = readFileSync(new URL('manifest.json', folder));
    assert.equal(createHash('sha256').update(raw).digest('hex'), manifest, copy + 'manifest.json');
    assert.ok(raw.equals(readFileSync(new URL(`../site/vendor/g17/${release}/manifest.json`, import.meta.url))), copy + 'manifest.json');
  }
  // The version the site uses carries v0.11.0 only; the released versions keep their v0.9.0 or v0.10.0.
  for (const d of ['api/latest', 'api/v0/v0.7']) assert.deepEqual(readdirSync(new URL(`../site/${d}/g17/`, import.meta.url)), ['v0.11.0'], d);
  for (const d of ['api/v0/v0.3', 'api/v0/v0.4', 'api/v0/v0.5', 'api/v0/v0.6']) assert.deepEqual(readdirSync(new URL(`../site/${d}/g17/`, import.meta.url)), ['v0.10.0'], d);
  for (const d of ['api/v0/v0.1', 'api/v0/v0.2']) assert.deepEqual(readdirSync(new URL(`../site/${d}/g17/`, import.meta.url)), ['v0.9.0'], d);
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
  const imported = [...read('vendor/g17/v0.11.0/index.mjs').matchAll(/from '\.\/([\w-]+)\.mjs'/g)].map(m => m[1]);
  assert.ok(imported.includes('gmail') && imported.includes('identity'));
  const { files } = JSON.parse(read('vendor/g17/v0.11.0/manifest.json'));
  const loader = read('api/latest/verify-release.mjs');
  const preloads = loader.match(/for \(const name of \[([^\]]+)\]\)/)[1].match(/'([\w-]+)'/g).map(s => s.slice(1, -1));
  for (const name of [...imported, 'index']) {
    assert.ok(files.some(f => f.path === name + '.mjs'), name + ' is in the manifest the loader checks');
    assert.ok(preloads.includes(name), name + ' is preloaded with its integrity');
  }
  assert.match(read('api/latest/store.mjs'), /from '\.\/g17\/v0\.11\.0\/index\.mjs'/);
  assert.match(loader, /R1-12/);
  for (const rel of ['api/latest/store.mjs', 'api/latest/drive-store.mjs', 'js/visit.mjs', 'js/check-page.mjs', 'api/latest/gis.mjs']) {
    assert.doesNotMatch(read(rel), /createGmail|GMAIL_SCOPES|gmail\.(?:readonly|send|modify)/, rel);
  }
});
