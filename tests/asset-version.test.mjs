// The build versions every same-origin script, module import and data file with one deploy id (tools/stamp-assets.mjs),
// so a returning browser cannot run a new page with a module cached from the last deploy. The vendored G17 release
// stays byte for byte as pinned, at the exact URL verify-release.mjs preloads with integrity.
// The browser version of this, across two deploys: node tools/upgrade-test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { deployId, stampModule, stampHtml } from '../tools/stamp-assets.mjs';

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
  copyFileSync(join(repo, 'tools/visit-pages.mjs'), join(work, 'tools/visit-pages.mjs'));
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

test("every relative import, import() and data URL in the built scripts carries this deploy's id, except the pinned G17 release", () => {
  let n = 0, vendor = 0;
  for (const f of walk(join(site, 'js'))) {
    const s = readFileSync(f, 'utf8');
    const refs = [...s.matchAll(/^(?:import|export)\b[^'"`;]*\bfrom\s*(['"])([^'"]+)\1|\bimport\s*\(\s*(['"])([^'"]+)\3|(['"`])(\.\.?\/[^'"`\s]+\.(?:mjs|js|css|json)(?:\?[^'"`\s]*)?)\5/gm)]
      .map((m) => m[2] ?? m[4] ?? m[6]);
    for (const ref of refs) {
      const [path, query] = ref.split('?');
      if (path.includes('/vendor/')) { assert.equal(query, undefined, `${rel(site, f)}: ${ref} must stay exactly the pinned URL`); vendor++; continue; }
      assert.equal(query, `v=${id}`, `${rel(site, f)}: ${ref} is not on this deploy's id`);
      assert.ok(existsSync(join(dirname(f), path)), `${rel(site, f)}: ${path} missing`);
      n++;
    }
  }
  assert.ok(n > 50, `only ${n} imports checked`);
  assert.ok(vendor >= 1, 'store.mjs imports G17 (drive-store.mjs no longer does since the data key moved to app data)');
});

test('the vendored G17 release is copied byte for byte, and its module URL is the one preloaded with integrity', () => {
  const src = join(repo, 'site/vendor/g17/v0.9.0');
  for (const f of walk(src)) assert.ok(readFileSync(f).equals(readFileSync(join(site, 'vendor/g17/v0.9.0', rel(src, f)))), rel(src, f));
  const verify = readFileSync(join(site, 'js/verify-release.mjs'), 'utf8');
  assert.equal(verify, readFileSync(join(repo, 'site/js/verify-release.mjs'), 'utf8').replace(/(\.\/[a-z-]+\.mjs)'/g, `$1?v=${id}'`), 'verify-release.mjs changed beyond its imports');
  assert.match(verify, /const pin = '4ba2a6798bfc194e69150b4f7b13c29fddfc796bd2551621ee10440f035c8bde';/);
  // The module map key the browser uses for store.mjs's import equals the URL preloadRelease binds to the digest.
  const base = 'https://health-check.example/js/';
  const store = readFileSync(join(site, 'js/store.mjs'), 'utf8').match(/from '([^']*vendor[^']*)'/)[1];
  const imported = new URL(store, `${base}store.mjs?v=${id}`).href;
  const preloaded = new URL('index.mjs', new URL('../vendor/g17/v0.9.0/', `${base}verify-release.mjs?v=${id}`)).href;
  assert.equal(imported, preloaded);
});

test('the deploy id changes when any script changes, and not otherwise', () => {
  const a = join(work, 'id-a');
  cpSync(join(repo, 'site'), a, { recursive: true });
  const first = deployId(a);
  writeFileSync(join(a, 'index.html'), '<!doctype html><title>changed page</title>');
  assert.equal(deployId(a), first, 'a page alone does not change the scripts');
  writeFileSync(join(a, 'js/device.mjs'), readFileSync(join(a, 'js/device.mjs'), 'utf8') + '\n// one more line\n');
  assert.notEqual(deployId(a), first);
});

test('the stamper leaves other hosts, Drive file names and the vendored path alone', () => {
  assert.equal(stampModule("import { a } from './a.mjs';", 'x'), "import { a } from './a.mjs?v=x';");
  assert.equal(stampModule("const name = 'test-check.json';", 'x'), "const name = 'test-check.json';");
  assert.equal(stampModule("import { b } from '../vendor/g17/v0.9.0/index.mjs';", 'x'), "import { b } from '../vendor/g17/v0.9.0/index.mjs';");
  assert.equal(stampHtml('<script src="https://accounts.google.com/gsi/client"></script>', 'x'), '<script src="https://accounts.google.com/gsi/client"></script>');
  assert.equal(stampHtml('<script type="module" src="js/meter.mjs"></script>', 'x'), '<script type="module" src="js/meter.mjs?v=x"></script>');
});
