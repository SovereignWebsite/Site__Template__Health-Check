// The vendored G17 libraries must equal cl-1.google.dev's releases byte for byte
// (SovereignWebsite/Site__Tool__Google__Appdata, branch dev):
//   site/vendor/g17/v0.11.0/: commit 9a022cd, site/api/v0/v0.11/v0.11.0/ (API v0.7 and so latest)
//   site/vendor/g17/v0.10.0/: commit b9ef2d7, site/api/v0/v0.10/v0.10.0/ (API v0.3 to v0.6; attested by Semgrep,
//                             Site__Platform__Semgrep dee1cb6)
//   site/vendor/g17/v0.9.0/:  commit 2113e24, site/api/v0/v0.9/v0.9.0/ (the reference for API v0.1 and v0.2's copies)
// No network: each upstream manifest is pinned here by its own hashes, and every file is checked against it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
// Each upstream manifest.json as copied, pinned by its hashes (sha256sum and openssl dgst -sha384 of the upstream file).
const RELEASES = {
  'v0.11.0': {
    sha256: 'c029d0f1f454f5e01cc9587c67624791a80a8caa2195e43f5d05532b7693d777',
    sri: 'sha384-kCrmH8z/VjNzMyW4ce/0QNZvMKz3B1egsXnfAgz5GAXBFaGaQJqocPOBJ3ooYBy2',
  },
  'v0.10.0': {
    sha256: '3552b35884a83ef60e21099efdb73aadfa38e193fee5fc8197b5d5d584e17d22',
    sri: 'sha384-ps+NwEgB711XYT1Nmz/l0hlayGv5DgYqJWqu9x6VGxCujx6rBuOGEBxmpL+zJ261',
  },
  'v0.9.0': {
    sha256: '4ba2a6798bfc194e69150b4f7b13c29fddfc796bd2551621ee10440f035c8bde',
    sri: 'sha384-EsQdN4Mr0nKDIWGdj6pOJPUqMwN+1Wi2PFvb6fFrX4GpGnMV5pCwcMg3Tk5QpY94',
  },
};
const dirOf = (release) => fileURLToPath(new URL(`../site/vendor/g17/${release}/`, import.meta.url));

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const sri384 = (buf) => `sha384-${createHash('sha384').update(buf).digest('base64')}`;

// Check one file's bytes against its manifest entry; returns the list of what differs.
function checkEntry(entry, buf) {
  const bad = [];
  if (buf.length !== entry.size) bad.push(`${entry.path}: size ${buf.length}, manifest ${entry.size}`);
  if (sha256(buf) !== entry.sha256) bad.push(`${entry.path}: sha256 differs`);
  if (sri384(buf) !== entry.integrity) bad.push(`${entry.path}: sha384 differs`);
  return bad;
}

test('the vendor folder holds exactly the pinned G17 releases', () => {
  assert.deepEqual(readdirSync(fileURLToPath(new URL('../site/vendor/g17/', import.meta.url))).sort(), Object.keys(RELEASES).sort());
});

for (const [release, pin] of Object.entries(RELEASES)) {
  const dir = dirOf(release);

  test(`the vendored manifest.json is the upstream G17 ${release} manifest, unchanged`, () => {
    const raw = readFileSync(join(dir, 'manifest.json'));
    assert.equal(sha256(raw), pin.sha256);
    assert.equal(sri384(raw), pin.sri);
    const m = JSON.parse(raw);
    assert.equal(m.version, release);
  });

  test(`every file in the vendored ${release} manifest matches its size, sha256 and sha384, and nothing else is in the folder`, () => {
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    assert.ok(m.files.length >= 9);
    for (const entry of m.files) assert.deepEqual(checkEntry(entry, readFileSync(join(dir, entry.path))), [], entry.path);
    const listed = new Set([...m.files.map((f) => f.path), 'manifest.json']);
    const present = walk(dir).map((f) => relative(dir, f).split('\\').join('/'));
    assert.deepEqual(present.sort(), [...listed].sort());
  });
}

test('one changed byte in a vendored file is caught', () => {
  const dir = dirOf('v0.11.0');
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const entry = m.files.find((f) => f.path === 'token.mjs');
  const buf = Buffer.from(readFileSync(join(dir, entry.path)));
  buf[100] ^= 1;
  const bad = checkEntry(entry, buf);
  assert.ok(bad.some((x) => x.includes('sha384 differs')), bad.join('; '));
});

test('the site imports G17 only from the pinned version', async () => {
  const store = readFileSync(fileURLToPath(new URL('../site/api/latest/store.mjs', import.meta.url)), 'utf8');
  // The API version's own byte copy of the vendored release (tests/g17-pin.test.mjs checks each copy).
  assert.match(store, /from '\.\/g17\/v0\.11\.0\/index\.mjs'/);
  const g17 = await import('../site/api/latest/g17/v0.11.0/index.mjs');
  assert.equal(g17.VERSION, 'v0.11.0');
});
