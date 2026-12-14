// Upgrade test: a returning browser goes from one deploy to the next without clearing its cache.
//   node tools/upgrade-test.mjs                         the next deploy (HEAD as deployed, then the working tree), and
//                                                       f727409^ -> f727409 (G17 v0.1.1 to v0.2.0), both built with this build
//   node tools/upgrade-test.mjs --from REV --to REV|working [--build own|current]
//   node tools/upgrade-test.mjs --from f727409^ --to f727409 --build own   shows the integrity failure (expect FAIL):
//   a cached verify-release.mjs still pins v0.1.1, which the new deploy no longer has
// --build own builds each revision with its own .github/ci/build.mjs (as it was deployed); current (the default for
// --to) uses this working tree's build.mjs and tools/stamp-assets.mjs. Needs Playwright's Chromium (as tools/check.sh).
//
// A local server stands in for GitHub Pages: every file with Cache-Control: max-age=600, an ETag and 304s, like
// https://health-check.template.sovereignweb.site/. One browser profile visits /check/ and /visit/ on the old deploy;
// the server then serves the new deploy and the same browser opens the home page for the first time, then reloads
// /visit/ and /check/ (a reload revalidates the page but takes fresh-in-cache scripts from the cache). Each page must
// load with no error and no integrity message, show the new version, and run only the new deploy's scripts and data.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => { for (const base of [import.meta.url, join(process.cwd(), 'x')]) { try { return createRequire(base)(name); } catch {} } return createRequire(join(tmpdir(), 'x'))(name); };
const { chromium } = load('playwright');

const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
const work = mkdtempSync(join(tmpdir(), 'hc-upgrade-'));
let builds = 0;

// Build one revision into its own folder; returns the _site path.
function build(rev, builder, label) {
  const dir = join(work, `${++builds}-${label}`);
  mkdirSync(dir);
  if (rev === 'working') for (const p of ['site', '.github/ci', 'tools']) cpSync(join(repo, p), join(dir, p), { recursive: true });
  else execFileSync('sh', ['-c', `git -C "$1" archive "$2" site .github/ci tools | tar -x -C "$3"`, 'sh', repo, rev, dir]);
  if (builder === 'current') {
    mkdirSync(join(dir, 'tools'), { recursive: true });
    copyFileSync(join(repo, '.github/ci/build.mjs'), join(dir, '.github/ci/build.mjs'));
    copyFileSync(join(repo, 'tools/stamp-assets.mjs'), join(dir, 'tools/stamp-assets.mjs'));
  }
  const sha = rev === 'working' ? 'working' : git('rev-parse', rev);
  execFileSync('node', ['.github/ci/build.mjs'], { cwd: dir, stdio: 'ignore', env: { ...process.env, SITE_VERSION: label, GITHUB_SHA: sha, GITHUB_REPOSITORY: '', GITHUB_RUN_ID: '' } });
  return join(dir, '_site');
}

const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.txt': 'text/plain', '.md': 'text/markdown' };
function serve() {
  const state = { root: null, deployed: '' };
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.includes('..')) { res.writeHead(400).end(); return; }
    let file = join(state.root, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404, { 'Cache-Control': 'max-age=600' }).end('not found'); return; }
    const body = readFileSync(file);
    const etag = '"' + createHash('sha1').update(body).digest('hex').slice(0, 16) + '"';
    const head = { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600', ETag: etag, 'Last-Modified': state.deployed };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head).end(); return; }
    res.writeHead(200, head).end(body);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, state, origin: `http://127.0.0.1:${server.address().port}` })));
}

const placeholder = /^(Opening the questionnaire…|Preparing your check-up…|Loading…)?$/;
const broken = /integrity|could not load|Could not verify/i;

async function scenario(from, to) {
  const name = `${from.rev}${from.builder === 'own' ? '' : ' (this build)'} -> ${to.rev}${to.builder === 'own' ? ' (its own build)' : ' (this build)'}`;
  const oldSite = build(from.rev, from.builder, 'old'), newSite = build(to.rev, to.builder, 'new');
  const { server, state, origin } = await serve();
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const problems = [];
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The old deploy: a returning visitor has been on two pages.
    state.root = oldSite; state.deployed = new Date(Date.now() - 60000).toUTCString();
    for (const p of ['/check/', '/visit/']) { await page.goto(origin + p); await settle(page); }
    // The new deploy goes live.
    state.root = newSite; state.deployed = new Date().toUTCString();
    const steps = [['/', 'first visit'], ['/visit/', 'reload'], ['/check/', 'reload']];
    for (const [p, how] of steps) {
      const seen = [];
      const onResponse = (r) => { const u = new URL(r.url()); if (u.origin === origin && /\.(m?js|json)$/.test(u.pathname)) seen.push(r); };
      if (how === 'reload') { await page.goto(origin + p); await settle(page); }
      errors.length = 0;
      page.on('response', onResponse);
      if (how === 'reload') await page.reload(); else await page.goto(origin + p);
      await settle(page);
      page.off('response', onResponse);
      const where = `${p} (${how})`;
      const text = await page.locator('body').innerText();
      const chip = await page.locator('a.sws-version').first().innerText().catch(() => '');
      if (broken.test(text)) problems.push(`${where}: the page says "${text.match(/[^\n]*(integrity|could not load|Could not verify)[^\n]*/i)?.[0].trim()}"`);
      if (errors.length) problems.push(`${where}: script error: ${errors.join(' | ')}`);
      if (!chip.startsWith('new ')) problems.push(`${where}: shows "${chip}", not the new version`);
      for (const r of seen) {
        const u = new URL(r.url());
        const file = join(newSite, u.pathname);
        if (!existsSync(file)) { problems.push(`${where}: asked for ${u.pathname}, which the new deploy does not have (an old module asked)`); continue; }
        const want = readFileSync(file);
        const got = await r.body().catch(() => null);
        if (got && !got.equals(want)) problems.push(`${where}: ${u.pathname}${u.search} came from the old deploy (cache)`);
      }
    }
  } finally {
    await browser.close(); server.close();
  }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}`);
  for (const p of problems) console.log(`     ${p}`);
  return problems.length === 0;
}

// Wait until the page's script has replaced its placeholder (or given up), then a moment for late imports.
async function settle(page) {
  await page.waitForLoadState('load');
  await page.waitForFunction((src) => { const s = document.getElementById('screen'); return !s || !new RegExp(src).test(s.textContent.trim()); }, placeholder.source, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
}

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
let runs;
if (arg('--from') || arg('--to')) {
  const b = arg('--build');
  runs = [[{ rev: arg('--from') || 'HEAD', builder: b || 'own' }, { rev: arg('--to') || 'working', builder: b || 'current' }]];
} else {
  runs = [
    [{ rev: 'HEAD', builder: 'own' }, { rev: 'working', builder: 'current' }],
    [{ rev: 'f727409^', builder: 'current' }, { rev: 'f727409', builder: 'current' }],
  ];
}
let ok = true;
try { for (const [a, b] of runs) ok = (await scenario(a, b)) && ok; } finally { rmSync(work, { recursive: true, force: true }); }
console.log(ok ? '\nUpgrade test passed.' : '\nUpgrade test FAILED.');
process.exit(ok ? 0 : 1);
