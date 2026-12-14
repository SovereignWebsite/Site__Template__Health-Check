// The health check API (site/api/, tools/api-release.mjs, docs/api-guide.md): a released version never changes,
// latest/ is a byte copy of the newest version, and the site runs on latest/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { versions, check, sync, release, start } from '../tools/api-release.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const api = join(repo, 'site/api');
const tool = join(repo, 'tools/api-release.mjs');
const run = (...args) => { try { return { code: 0, out: execFileSync('node', [tool, ...args], { encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; } };
// The version in progress and the newest release follow the repository, so a freeze needs no test edit.
const all = versions(api);
const cur = all.at(-1).version;
const prev = all.filter((v) => v.released).at(-1).version;
const bump = (v) => v.replace(/\d+$/, (n) => String(Number(n) + 1));
const esc = (v) => v.replace('.', '\\.');
const copy = () => { const d = mkdtempSync(join(tmpdir(), 'hc-api-')); cpSync(api, d, { recursive: true }); return d; };

test('the API in this repository passes its check: released versions hold, the newest is in progress, latest = it', () => {
  const r = run('check');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /v0\.1: released 2026-12-14, \d+ files match the manifest/);
  assert.match(r.out, new RegExp(`${esc(cur)}: in progress`));
  assert.match(r.out, new RegExp(`latest/ = ${esc(cur)}`));
  assert.ok(all.slice(0, -1).every((v) => v.released) && !all.at(-1).released, 'every version but the newest is released');
  const index = JSON.parse(readFileSync(join(api, 'index.json'), 'utf8'));
  assert.equal(index.latest.version, cur);
  assert.equal(index.newest_release, prev);
  assert.equal(index.rule, 'anything named latest moves; everything else is written once and never changed');
});

test('v0.1 is self-contained: its modules, data and its own G17, and no import leaves the folder', () => {
  const v = join(api, 'v0/v0.1');
  for (const f of ['store.mjs', 'drive-store.mjs', 'crypto.mjs', 'config.js', 'verify-release.mjs', 'data/questions.json', 'data/body-map.json', 'data/questions.schema.json', 'g17/v0.9.0/index.mjs', 'g17/v0.9.0/manifest.json', 'notes/release.md', 'notes/security.md']) assert.ok(existsSync(join(v, f)), f);
  assert.match(readFileSync(join(v, 'store.mjs'), 'utf8'), /from '\.\/g17\/v0\.9\.0\/index\.mjs'/);
  assert.match(readFileSync(join(v, 'verify-release.mjs'), 'utf8'), /new URL\('\.\/g17\/v0\.9\.0\/', import\.meta\.url\)/);
  assert.match(readFileSync(join(v, 'notes/release.md'), 'utf8'), /First release of the health check API/);
  const m = JSON.parse(readFileSync(join(v, 'manifest.json'), 'utf8'));
  assert.equal(m.base, '/api/v0/v0.1/');
  assert.ok(m.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256) && /^sha384-/.test(f.sri) && f.bytes > 0));
  assert.equal(m.importmap.integrity['/api/v0/v0.1/store.mjs'], m.files.find((f) => f.path === 'store.mjs').sri);
});

test("the site's pages import the API through latest/, never a module of their own copy", () => {
  const js = join(repo, 'site/js');
  for (const f of ['store.mjs', 'crypto.mjs', 'questionnaire.mjs', 'config.js']) assert.ok(!existsSync(join(js, f)), f + ' lives in the API now');
  const glue = readdirSync(js).map((f) => readFileSync(join(js, f), 'utf8').replace(/^\s*\/\/.*$/gm, '')).join('\n'); // code, not comments
  // Through one file, site/js/api.mjs (a test in site-config.test.mjs keeps every other page module off ../api/).
  assert.match(readFileSync(join(js, 'api.mjs'), 'utf8'), /import\(\/\* preload if imported \*\/ '\.\.\/api\/latest\/drive-store\.mjs'\)/);
  assert.doesNotMatch(glue, /api\/v0\//, 'the site takes latest');
  assert.doesNotMatch(glue, /\.\.\/vendor\//, 'G17 comes with the API version');
});

test('a changed, added or removed file in a released version fails the check', () => {
  for (const change of [
    (d) => appendFileSync(join(d, 'v0/v0.1/crypto.mjs'), '\n// changed\n'),
    (d) => writeFileSync(join(d, 'v0/v0.1/extra.mjs'), 'export {};\n'),
    (d) => rmSync(join(d, 'v0/v0.1/data/body-map.json')),
    (d) => appendFileSync(join(d, 'v0/v0.1/notes/release.md'), 'edited\n'),
    (d) => appendFileSync(join(d, 'v0/v0.1/manifest.json'), ' '),
  ]) {
    const d = copy();
    try {
      assert.equal(check(d).errors.length, 0);
      change(d);
      const r = run('check', '--api', d);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /never change|changed after release|missing/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});

test('latest/ must equal the newest version: an edit to the version in progress alone fails until sync', () => {
  const d = copy();
  try {
    appendFileSync(join(d, `v0/${cur}/results.mjs`), '\n// work in progress\n');
    let r = run('check', '--api', d);
    assert.equal(r.code, 1);
    assert.match(r.out, new RegExp(`latest/ is not a byte copy of ${esc(cur)} \\(changed results\\.mjs\\)`));
    sync(d);
    r = run('check', '--api', d);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, new RegExp(`${esc(cur)}: in progress \\(since ${esc(prev)}: \\d+ changed, \\d+ added, \\d+ removed\\)`));
    writeFileSync(join(d, 'latest/results.mjs'), 'export {};\n');
    assert.equal(run('check', '--api', d).code, 1, 'an edit made in latest/ is not the version');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('release freezes the version in progress, start copies it to the next one; neither touches a released folder', () => {
  const d = copy();
  try {
    appendFileSync(join(d, `v0/${cur}/results.mjs`), '\n// a change\n');
    assert.throws(() => start(d, bump(cur)), /still in progress/);
    release(d, cur, { notes: 'A test release.', date: '2026-12-15' });
    assert.equal(check(d).errors.length, 0, check(d).errors.join('\n'));
    assert.throws(() => release(d, cur), /already released/);
    const notes = readFileSync(join(d, `v0/${cur}/notes/release.md`), 'utf8');
    assert.match(notes, new RegExp(`# ${esc(cur)}, after ${esc(prev)}`));
    assert.match(notes, /- changed: `results\.mjs`/);
    assert.ok(readFileSync(join(d, 'latest/manifest.json')).equals(readFileSync(join(d, `v0/${cur}/manifest.json`))));
    assert.throws(() => start(d, cur), /exists already/);
    assert.throws(() => start(d, 'v0.1'), /exists already/);
    const next = bump(cur);
    start(d, next);
    assert.ok(!existsSync(join(d, `v0/${next}/manifest.json`)));
    assert.match(readFileSync(join(d, `v0/${next}/notes/release.md`), 'utf8'), /in progress/);
    assert.ok(readFileSync(join(d, `v0/${next}/results.mjs`)).equals(readFileSync(join(d, `v0/${cur}/results.mjs`))));
    const r = check(d);
    assert.deepEqual(r.errors, []);
    assert.ok(r.notes.includes(`latest/ = ${next}`));
    assert.equal(JSON.parse(readFileSync(join(d, 'index.json'), 'utf8')).newest_release, cur);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a module that imports from outside its version folder fails the check', () => {
  const d = copy();
  try {
    appendFileSync(join(d, `v0/${cur}/results.mjs`), "\nimport '../../../js/meter.mjs';\n");
    sync(d);
    const r = check(d);
    assert.ok(r.errors.some((e) => /climbs out of the version folder/.test(e)), r.errors.join('\n'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a root-absolute or full-URL import in a version folder fails the check (review HC50-1)', () => {
  for (const line of ["\nimport '/js/meter.mjs';\n", "\nexport { x } from 'https://example.org/x.mjs';\n", "\nconst m = import('/api/latest/store.mjs');\n",
    "\nconst u = new URL('/data/body-map.json', import.meta.url);\n"]) {
    const d = copy();
    try {
      appendFileSync(join(d, `v0/${cur}/results.mjs`), line);
      sync(d);
      const r = check(d);
      assert.ok(r.errors.some((e) => /is not a relative path inside the version folder/.test(e)), line + r.errors.join('\n'));
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});
