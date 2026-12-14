// The build versions every same-origin script, module import and data file with one deploy id (tools/stamp-assets.mjs),
// so a returning browser cannot run a new page with a module cached from the last deploy. The vendored G17 release
// (and each API version's copy of it) stays byte for byte as pinned, at the exact URL verify-release.mjs preloads with
// integrity, and so does every released API version (site/api/vN/vN.M/ with its manifest.json). Then every page gets a
// modulepreload for each module of its static graph.
// The browser version of this, across two deploys: node tools/upgrade-test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { deployId, stampModule, stampHtml } from '../tools/stamp-assets.mjs';
import { versions } from '../tools/api-release.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const rel = (root, p) => relative(root, p).split(sep).join('/');
let work, site, id;

before(() => {
  work = mkdtempSync(join(tmpdir(), 'hc-assets-'));
  cpSync(join(repo, 'site'), join(work, 'site'), { recursive: true });
  mkdirSync(join(work, '.github/ci'), { recursive: true });
  mkdirSync(join(work, 'tools'));
  copyFileSync(join(repo, '.github/ci/build.mjs'), join(work, '.github/ci/build.mjs'));
  copyFileSync(join(repo, 'tools/stamp-assets.mjs'), join(work, 'tools/stamp-assets.mjs'));
  const out = execFileSync('node', ['.github/ci/build.mjs'], { cwd: work, encoding: 'utf8', env: { ...process.env, SITE_VERSION: 'v0.0.0-test' } });
  id = out.match(/assets \?v=([0-9a-f]{12})/)?.[1];
  site = join(work, '_site');
});
after(() => rmSync(work, { recursive: true, force: true }));

test('the build reports one deploy id', () => assert.match(id ?? '', /^[0-9a-f]{12}$/));

test('every same-origin script and stylesheet in every built page is versioned, and the file exists', () => {
  let n = 0;
  for (const f of walk(site).filter((p) => p.endsWith('.html'))) {
    const s = readFileSync(f, 'utf8');
    for (const [tag, ref] of [...s.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map((m) => [m[0], m[1]])
      .concat([...s.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)].map((m) => [m[0], m[1]]))) {
      if (/^https?:|^\/\//.test(ref)) continue;
      const [path, query] = ref.split('?');
      assert.ok(/^v=[0-9a-f]{10,12}$/.test(query ?? ''), `${rel(site, f)}: ${tag} is not versioned`);
      if (tag.startsWith('<script')) assert.equal(query, `v=${id}`, `${rel(site, f)}: ${tag} is not on this deploy's id`);
      assert.ok(existsSync(path.startsWith('/') ? join(site, path) : join(dirname(f), path)), `${rel(site, f)}: ${path} missing`);
      n++;
    }
  }
  assert.ok(n > 30, `only ${n} references checked`);
});

const released = () => versions(join(site, 'api')).filter((v) => v.released);
test("every relative import, import() and data URL in the built scripts carries this deploy's id, except the pinned G17 release", () => {
  let n = 0, vendor = 0;
  // The site's page code, latest/ and the version in progress; not G17 and not a released version.
  const scripts = [...walk(join(site, 'js')), ...walk(join(site, 'api')).filter((f) => /\.m?js$/.test(f) && !f.includes('/g17/') && !released().some((v) => f.startsWith(v.dir + sep)))];
  assert.ok(scripts.some((f) => f.endsWith('api/latest/store.mjs')));
  for (const f of scripts) {
    const s = readFileSync(f, 'utf8');
    const refs = [...s.matchAll(/^(?:import|export)\b[^'"`;]*\bfrom\s*(['"])([^'"]+)\1|\bimport\s*\(\s*(['"])([^'"]+)\3|(['"`])(\.\.?\/[^'"`\s]+\.(?:mjs|js|css|json)(?:\?[^'"`\s]*)?)\5/gm)]
      .map((m) => m[2] ?? m[4] ?? m[6]);
    for (const ref of refs) {
      const [path, query] = ref.split('?');
      if (path.includes('/vendor/') || path.includes('g17/')) { assert.equal(query, undefined, `${rel(site, f)}: ${ref} must stay exactly the pinned URL`); vendor++; continue; }
      assert.equal(query, `v=${id}`, `${rel(site, f)}: ${ref} is not on this deploy's id`);
      assert.ok(existsSync(join(dirname(f), path)), `${rel(site, f)}: ${path} missing`);
      n++;
    }
  }
  assert.ok(n > 50, `only ${n} imports checked`);
  assert.ok(vendor >= 1, 'store.mjs imports G17 (drive-store.mjs no longer does since the data key moved to app data)');
});

test('a released API version is copied byte for byte (no ?v=): its manifest still holds', () => {
  assert.ok(released().length >= 1);
  for (const v of released()) {
    const m = JSON.parse(readFileSync(join(v.dir, 'manifest.json'), 'utf8'));
    for (const f of m.files) {
      const b = readFileSync(join(v.dir, f.path));
      assert.equal(createHash('sha256').update(b).digest('hex'), f.sha256, `${v.version}/${f.path}`);
    }
  }
});

test('every page with a module script preloads its static module graph, at the exact URLs its imports ask for', () => {
  let pages = 0;
  for (const f of walk(site).filter((p) => p.endsWith('.html'))) {
    const s = readFileSync(f, 'utf8');
    const preloads = [...s.matchAll(/<link rel="modulepreload" href="([^"]+)"(?: integrity="([^"]+)")?>/g)];
    if (!/<script\b[^>]*type="module"/.test(s)) { assert.equal(preloads.length, 0, rel(site, f)); continue; }
    pages++;
    // Agent access (v0.5, config.agentAccess): agent-grants.mjs and qr.mjs load only by a plain dynamic import, when used.
    for (const [, href] of preloads) assert.doesNotMatch(href, /(?:agent-grants|qr)\.mjs/, `${rel(site, f)} preloads ${href}`);
    for (const [tag, href, integrity] of preloads) {
      assert.ok(!/^\/|^[a-z]+:/i.test(href), `${rel(site, f)}: ${tag} is relative`);
      const [path, query] = href.split('?');
      const file = join(dirname(f), path);
      assert.ok(existsSync(file), `${rel(site, f)}: ${path} missing`);
      if (path.includes('g17/')) {
        assert.equal(query, undefined, tag);
        assert.equal(integrity, 'sha384-' + createHash('sha384').update(readFileSync(file)).digest('base64'), tag);
      } else assert.equal(query, `v=${id}`, tag);
    }
    assert.equal(new Set(preloads.map((m) => m[1])).size, preloads.length, `${rel(site, f)}: no preload twice`);
  }
  assert.ok(pages > 20, `${pages} pages`);
  // The visit preloads the visit itself (import(/* preload */ './visit.mjs')) and the store, but never runs them early.
  const visit = readFileSync(join(site, 'visit/index.html'), 'utf8');
  for (const m of ['../js/visit.mjs?v=', '../api/latest/store.mjs?v=', '../api/latest/verify-release.mjs?v=', '../api/latest/g17/v0.11.0/index.mjs"']) assert.ok(visit.includes(`href="${m}`), m);
  assert.equal(visit.match(/<script\b/g).length, 4, 'still four scripts (the family bar the fourth)');
  // The Google tier comes through api.mjs's loaders (import(/* preload if imported */ ...)): preloaded on a page whose code
  // imports the loader (the visit: loadDriveStore), never on a page that only uses the light part (the doctor page).
  assert.ok(visit.includes('href="../api/latest/drive-store.mjs?v='), 'the visit preloads drive-store.mjs');
  assert.ok(visit.includes('href="../js/api.mjs?v='), 'the visit preloads api.mjs');
  const doctor = readFileSync(join(site, 'doctor/index.html'), 'utf8');
  assert.ok(doctor.includes('href="../js/api.mjs?v='), 'the doctor page preloads api.mjs');
  for (const m of ['store.mjs', 'drive-store.mjs', 'g17/']) assert.ok(!doctor.includes(`href="../api/latest/${m}`), `the doctor page does not preload ${m}`);
});

test('the vendored G17 release is copied byte for byte, and its module URL is the one preloaded with integrity', () => {
  // API v0.1 and v0.2 carry G17 v0.9.0; v0.3 to v0.6 v0.10.0; v0.7, and so latest, v0.11.0. Each copy equals the
  // vendored release.
  const g17Of = (v) => (v.n[1] >= 7 ? 'v0.11.0' : v.n[1] >= 3 ? 'v0.10.0' : 'v0.9.0');
  const copies = [['v0.11.0', 'vendor/g17/v0.11.0'], ['v0.10.0', 'vendor/g17/v0.10.0'], ['v0.9.0', 'vendor/g17/v0.9.0'], ['v0.11.0', 'api/latest/g17/v0.11.0'],
    ...versions(join(site, 'api')).map((v) => [g17Of(v), rel(site, v.dir) + '/g17/' + g17Of(v)])];
  for (const [release, copy] of copies) {
    const src = join(repo, 'site/vendor/g17', release);
    for (const f of walk(src)) assert.ok(readFileSync(f).equals(readFileSync(join(site, copy, rel(src, f)))), copy + '/' + rel(src, f));
  }
  const verify = readFileSync(join(site, 'api/latest/verify-release.mjs'), 'utf8');
  assert.equal(verify, readFileSync(join(repo, 'site/api/latest/verify-release.mjs'), 'utf8').replace(/(\.\/[a-z-]+\.mjs)'/g, `$1?v=${id}'`), 'verify-release.mjs changed beyond its imports');
  assert.match(verify, /const pin = 'c029d0f1f454f5e01cc9587c67624791a80a8caa2195e43f5d05532b7693d777';/);
  // The module map key the browser uses for store.mjs's import equals the URL preloadRelease binds to the digest.
  const base = 'https://health-check.example/api/latest/';
  const store = readFileSync(join(site, 'api/latest/store.mjs'), 'utf8').match(/from '([^']*g17[^']*)'/)[1];
  const imported = new URL(store, `${base}store.mjs?v=${id}`).href;
  const preloaded = new URL('index.mjs', new URL('./g17/v0.11.0/', `${base}verify-release.mjs?v=${id}`)).href;
  assert.equal(imported, preloaded);
});

test('the deploy id changes when any script changes, and not otherwise', () => {
  const a = join(work, 'id-a');
  cpSync(join(repo, 'site'), a, { recursive: true });
  const first = deployId(a);
  writeFileSync(join(a, 'index.html'), '<!doctype html><title>changed page</title>');
  assert.equal(deployId(a), first, 'a page alone does not change the scripts');
  writeFileSync(join(a, 'api/latest/device.mjs'), readFileSync(join(a, 'api/latest/device.mjs'), 'utf8') + '\n// one more line\n');
  assert.notEqual(deployId(a), first);
});

test('the stamper leaves other hosts, Drive file names and the vendored path alone', () => {
  assert.equal(stampModule("import { a } from './a.mjs';", 'x'), "import { a } from './a.mjs?v=x';");
  assert.equal(stampModule("const name = 'test-check.json';", 'x'), "const name = 'test-check.json';");
  assert.equal(stampModule("import { b } from '../vendor/g17/v0.9.0/index.mjs';", 'x'), "import { b } from '../vendor/g17/v0.9.0/index.mjs';");
  assert.equal(stampModule("import { b } from './g17/v0.9.0/index.mjs';", 'x'), "import { b } from './g17/v0.9.0/index.mjs';");
  assert.equal(stampHtml('<script src="https://accounts.google.com/gsi/client"></script>', 'x'), '<script src="https://accounts.google.com/gsi/client"></script>');
  assert.equal(stampHtml('<script type="module" src="js/meter.mjs"></script>', 'x'), '<script type="module" src="js/meter.mjs?v=x"></script>');
});
