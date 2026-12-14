// Version every same-origin script, module import and data file in a built site with one deploy id, so a returning
// browser never mixes a cached file from the last deploy with this one.
// Called by .github/ci/build.mjs after it has copied site/ to _site; also usable alone: node tools/stamp-assets.mjs _site
//
// Why: GitHub Pages sends Cache-Control: max-age=600 for every file, and each URL is cached on its own. A reload
// revalidates the page but takes its scripts from the cache, and a first visit to one page reuses modules cached by
// another. So a new page could run with modules from the last deploy (13 Dec 2026: "a file did not pass its integrity
// check" until the cache was cleared). With ?v=<id> on every reference, a new page asks for new URLs all the way down
// its import graph.
//
// The id is a hash of every file the pages load (everything but the HTML), so a deploy that changes no script keeps
// its cache, and any change gives every reference a new URL at once: one deploy is consistent with itself.
// Not touched, because their URLs never change under the same bytes:
// - a G17 release (site/vendor/g17/vX/, and each API version's own copy at g17/vX/), pinned byte for byte by its
//   manifest.json. Its import URL must stay exactly the one verify-release.mjs preloads with integrity, or the
//   browser's module map would not be bound to the pinned digests.
// - a released API version (site/api/vN/vN.M/ holding manifest.json): written once and never changed, its files are
//   pinned by their manifest's integrity hashes, so a ?v= inside them would break the release (docs/api-guide.md).
// Stamped like the site's own scripts: site/api/latest/ (it moves with every release) and the version in progress.
//
// Then every page gets <link rel="modulepreload"> for the whole static module graph of its module scripts (same
// origin only; a dynamic import() is left out unless marked preload, or preload if imported for a loader that page's
// code imports), so the browser fetches the graph in parallel instead of discovering it one level at a time. Each
// preload's URL is exactly the URL the import asks for (?v= included), so the module map reuses it; a file in a
// pinned folder carries its manifest's integrity.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep, posix as px } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const posix = (p) => p.split(sep).join('/');
const vendored = (ref) => /(^|\/)vendor\/|(^|\/)g17\/v\d/.test(ref);
// A released API version: api/vN/vN.M/ with its manifest.json (the folder in progress has none yet).
const releaseOf = (rel) => /^api\/v\d+\/v\d+\.\d+\//.exec(rel)?.[0];
const frozen = (dir, rel) => { const r = releaseOf(rel); return !!r && existsSync(join(dir, r, 'manifest.json')); };
const pinned = (dir, rel) => vendored(rel) || frozen(dir, rel);
// Where a reference written in the file at rel points, as a path from the site root (null for another host).
const target = (rel, ref) => otherHost(ref) ? null : px.normalize(ref.startsWith('/') ? ref.slice(1) : px.join(px.dirname(rel), ref.split(/[?#]/)[0]));
const otherHost = (ref) => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(ref);

// One id for the deploy: sha256 over the path and bytes of every file but the pages and the build's own records.
export function deployId(dir) {
  const h = createHash('sha256');
  for (const f of walk(dir).map((p) => posix(relative(dir, p))).sort()) {
    if (f.endsWith('.html') || f === 'version.json' || f === 'changes.json') continue;
    h.update(f).update('\0').update(readFileSync(join(dir, f))).update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

// In a page: <script src="..."> on this site. Stylesheets already carry ?v=<file hash> from build.mjs.
export function stampHtml(s, id, keep = vendored) {
  return s.replace(/<script\b[^>]*>/gi, (tag) => tag.replace(/\bsrc=(["'])([^"'?#]+\.m?js)\1/i, (m, q, ref) =>
    otherHost(ref) || keep(ref) ? m : `src=${q}${ref}?v=${id}${q}`));
}

// In a script or module: every relative path literal to a script, stylesheet or data file ('./x.mjs', '../data/q.json').
// That covers static imports, export-from, import(), new URL('../data/questions.json', import.meta.url) and the
// Digital Me viewer's srcdoc. A name without ./ or ../ (a Drive file name such as 'test-check.json') is left alone.
export function stampModule(s, id, keep = vendored) {
  return s.replace(/(['"`])(\.\.?\/[^'"`\s?#]+\.(?:mjs|js|css|json))\1/g, (m, q, ref) =>
    keep(ref) ? m : `${q}${ref}?v=${id}${q}`);
}

// The static imports of a module: import ... from '...', export ... from '...', import '...'. An import() is left
// out (it may never run), unless it is marked import(/* preload */ './x.mjs'): the visit's entry loads the visit that
// way, after checking G17, and every page that opens the visit needs it.
// A loader marked import(/* preload if imported */ '...'), as site/js/api.mjs writes its Google tier
// (export const loadStore = () => import(/* preload if imported */ '../api/latest/store.mjs')), is preloaded only on a
// page whose graph imports that loader by name: the visit and the check page get the store and G17, the many pages
// that use only the light part of api.mjs (the meter on every article) do not.
const loaders = (s) => [...s.matchAll(/\b([A-Za-z_$][\w$]*)\s*=\s*\(\)\s*=>\s*import\(\s*\/\*\s*preload if imported\s*\*\/\s*(['"])([^'"]+)\2\s*\)/g)].map((m) => [m[1], m[3]]);
const importedNames = (s) => [...s.matchAll(/^\s*import\s*\{([^}]*)\}\s*from\b/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean));
const staticImports = (s) => [...s.matchAll(/^\s*(?:import|export)\b[^'"`;()]*?\bfrom\s*(['"])([^'"]+)\1|^\s*import\s*(['"])([^'"]+)\3|\bimport\(\s*\/\*\s*preload\s*\*\/\s*(['"])([^'"]+)\5\s*\)/gm)].map((m) => m[2] ?? m[4] ?? m[6]);

// The integrity of a file in a pinned folder, from the nearest manifest.json that lists it (G17's or a release's).
function integrityOf(dir, rel) {
  if (!pinned(dir, rel)) return '';
  for (let d = px.dirname(rel); d && d !== '.'; d = px.dirname(d)) {
    const m = join(dir, d, 'manifest.json');
    if (!existsSync(m)) continue;
    try {
      const want = px.relative(d, rel), files = JSON.parse(readFileSync(m, 'utf8')).files || [];
      const f = files.find((x) => x.path === want);
      return f?.integrity || f?.sri || '';
    } catch { return ''; }
  }
  return '';
}

// <link rel="modulepreload"> for every module a page's module scripts reach through static imports, in the order
// found (breadth first), with the exact URL each import asks for. A missing file is left to quality.mjs to report.
export function preloadTags(dir, page, html) {
  const base = new URL('https://site.invalid/' + page);
  const entries = [...html.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*>/gi)].map((m) => /\bsrc=["']([^"']+)["']/i.exec(m[0])?.[1]).filter((r) => r && !otherHost(r));
  const seen = new Set(entries.map((r) => new URL(r, base).href)), queue = [...seen], out = [];
  const names = new Set(), waiting = [];
  const add = (spec, url) => {
    if (otherHost(spec) || !/^\.\.?\/|^\//.test(spec)) return;
    const child = new URL(spec, url);
    if (child.origin !== base.origin || seen.has(child.href)) return;
    seen.add(child.href); queue.push(child.href);
    const childRel = decodeURIComponent(child.pathname.slice(1)), integrity = integrityOf(dir, childRel);
    const href = px.relative(px.dirname('/' + page), child.pathname) + child.search;
    out.push(`<link rel="modulepreload" href="${href}"${integrity ? ` integrity="${integrity}"` : ''}>`);
  };
  while (queue.length) {
    while (queue.length) {
      const url = new URL(queue.shift()), rel = decodeURIComponent(url.pathname.slice(1));
      let s; try { s = readFileSync(join(dir, rel), 'utf8'); } catch { continue; }
      for (const n of importedNames(s)) names.add(n);
      for (const [name, spec] of loaders(s)) waiting.push([name, spec, url]);
      for (const spec of staticImports(s)) add(spec, url);
    }
    // Once the graph so far is read: each loader some module imports, and then what that reaches.
    for (let i = waiting.length - 1; i >= 0; i--) if (names.has(waiting[i][0])) { const [, spec, url] = waiting.splice(i, 1)[0]; add(spec, url); }
  }
  return out;
}

export function stampAssets(dir) {
  const id = deployId(dir);
  let pages = 0, scripts = 0, preloads = 0;
  const all = walk(dir).map((p) => [p, posix(relative(dir, p))]);
  for (const [p, rel] of all) {
    if (pinned(dir, rel)) continue;
    const isPage = rel.endsWith('.html'), isScript = /\.m?js$/.test(rel);
    if (!isPage && !isScript) continue;
    const keep = (ref) => vendored(ref) || (!otherHost(ref) && pinned(dir, target(rel, ref)));
    const s = readFileSync(p, 'utf8');
    const t = isPage ? stampHtml(s, id, keep) : stampModule(s, id, keep);
    if (t !== s) { writeFileSync(p, t); isPage ? pages++ : scripts++; }
  }
  // After every file is stamped, so each preload names the URL its import really asks for.
  for (const [p, rel] of all) {
    if (!rel.endsWith('.html') || pinned(dir, rel)) continue;
    const s = readFileSync(p, 'utf8');
    if (/<link rel="modulepreload"/.test(s) || !/<\/head>/i.test(s)) continue;
    const tags = preloadTags(dir, rel, s);
    if (!tags.length) continue;
    writeFileSync(p, s.replace(/<\/head>/i, tags.join('\n') + '\n</head>'));
    preloads += tags.length;
  }
  return { id, pages, scripts, preloads };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = stampAssets(process.argv[2] || '_site');
  console.log(`assets versioned ?v=${r.id}: ${r.pages} pages, ${r.scripts} scripts, ${r.preloads} module preloads`);
}
