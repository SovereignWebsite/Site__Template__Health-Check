// The health check API: site/api/, served at /api/. One rule: anything named latest moves; everything else, once
// released, is written once and never changed (docs/api-guide.md).
//
//   site/api/v0/v0.1/     a released version: its modules, data/, its own copy of G17 (g17/v0.9.0/), notes/ and
//                         manifest.json (every file's bytes, sha256 and SRI hash). Frozen: a change is a new version.
//   site/api/v0/v0.2/     the version in progress: a byte copy of the last release, then edited. No manifest.json yet.
//   site/api/latest/      a byte copy of the newest version folder, the one the site's own pages import.
//   site/api/index.json   every version, its status and the sha256 of its manifest.
//
// node tools/api-release.mjs check              verify every release against its manifest, latest against the newest
//                                               version, index.json, and that no file imports from outside its folder
// node tools/api-release.mjs sync               copy the version in progress to latest/ (run after every edit)
// node tools/api-release.mjs release v0.2 --notes "what changed" [--security "..."] [--date 2026-12-14]
//                                               freeze the version in progress: notes/ and manifest.json
// node tools/api-release.mjs start v0.3         copy the newest release to the next folder, in progress
// Option for every command: --api <dir> (default site/api), used by the tests on a copy.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync, cpSync, statSync } from 'node:fs';
import { join, relative, sep, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RULE = 'anything named latest moves; everything else is written once and never changed';
const posix = (p) => p.split(sep).join('/');
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const files = (dir) => walk(dir).map((p) => posix(relative(dir, p))).sort();
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const sri = (b) => 'sha384-' + createHash('sha384').update(b).digest('base64');
const parse = (v) => { const m = /^v(\d+)\.(\d+)$/.exec(v || ''); return m ? [Number(m[1]), Number(m[2])] : null; };
const today = () => new Date().toISOString().slice(0, 10);

// Every version folder, oldest first: { version, dir, path, released }.
export function versions(api) {
  const out = [];
  for (const major of existsSync(api) ? readdirSync(api) : []) {
    if (!/^v\d+$/.test(major) || !statSync(join(api, major)).isDirectory()) continue;
    for (const v of readdirSync(join(api, major))) {
      const n = parse(v);
      if (!n || `v${n[0]}` !== major) continue;
      const dir = join(api, major, v);
      out.push({ version: v, n, dir, path: `/api/${major}/${v}/`, released: existsSync(join(dir, 'manifest.json')) });
    }
  }
  return out.sort((a, b) => a.n[0] - b.n[0] || a.n[1] - b.n[1]);
}

export function manifestFor(dir, version, path, released) {
  const list = files(dir).filter((f) => f !== 'manifest.json').map((f) => {
    const b = readFileSync(join(dir, f));
    return { path: f, bytes: b.length, sha256: sha256(b), sri: sri(b) };
  });
  const integrity = Object.fromEntries(list.filter((f) => /\.m?js$/.test(f.path)).map((f) => [path + f.path, f.sri]));
  return {
    v: 1, kind: 'health-check/api/v1', version, immutable: true, released, base: path, rule: RULE,
    files: list,
    importmap: { imports: { 'health-check/': path }, integrity },
  };
}

function indexFor(api) {
  const vs = versions(api);
  const newest = vs.at(-1), lastRelease = vs.filter((v) => v.released).at(-1);
  return {
    v: 1, about: 'The health check API: reusable modules and data, one folder per version.', rule: RULE,
    latest: newest ? { path: '/api/latest/', version: newest.version, status: newest.released ? 'released' : 'in progress' } : null,
    newest_release: lastRelease?.version ?? null,
    versions: vs.slice().reverse().map((v) => {
      if (!v.released) return { version: v.version, path: v.path, status: 'in progress' };
      const raw = readFileSync(join(v.dir, 'manifest.json'));
      return { version: v.version, path: v.path, status: 'released', released: JSON.parse(raw).released, manifest: v.path + 'manifest.json', manifest_sha256: sha256(raw) };
    }),
  };
}
const writeIndex = (api) => writeFileSync(join(api, 'index.json'), JSON.stringify(indexFor(api), null, 1) + '\n');

// Files that differ between two folders: { added, removed, changed }, ignoring manifest.json and notes/.
export function diff(a, b, ignore = (f) => f === 'manifest.json' || f.startsWith('notes/')) {
  const fa = new Set(existsSync(a) ? files(a).filter((f) => !ignore(f)) : []), fb = new Set(existsSync(b) ? files(b).filter((f) => !ignore(f)) : []);
  return {
    added: [...fb].filter((f) => !fa.has(f)),
    removed: [...fa].filter((f) => !fb.has(f)),
    changed: [...fa].filter((f) => fb.has(f) && !readFileSync(join(a, f)).equals(readFileSync(join(b, f)))),
  };
}
const same = (d) => !d.added.length && !d.removed.length && !d.changed.length;

// Relative references in a module (imports, import(), new URL('./x', import.meta.url)) must stay inside its version
// folder, so a pinned folder works from any page and any site.
function escapes(dir) {
  const bad = [];
  for (const f of files(dir).filter((x) => /\.m?js$/.test(x))) {
    const s = readFileSync(join(dir, f), 'utf8');
    for (const m of s.matchAll(/(['"`])(\.\.?\/[^'"`\s?#]+)\1/g)) {
      const target = resolve(dirname(join(dir, f)), m[2]);
      if (!target.startsWith(resolve(dir) + sep)) bad.push(`${f}: ${m[2]} climbs out of the version folder`);
      else if (/\.(m?js|json|css)$/.test(m[2]) && !existsSync(target)) bad.push(`${f}: ${m[2]} is missing`);
    }
    // Module specifiers (static import and export from, import(), new URL(..., import.meta.url)) must be relative:
    // a root-absolute path or a full URL would load code from outside the pinned folder (review HC50-1).
    const specs = [...s.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"`])([^'"`]+)\1/g),
      ...s.matchAll(/\bnew\s+URL\s*\(\s*(['"`])([^'"`]+)\1\s*,\s*import\.meta\.url/g)].map((m) => m[2]);
    for (const spec of specs) if (!/^\.\.?\//.test(spec)) bad.push(`${f}: ${spec} is not a relative path inside the version folder`);
  }
  return bad;
}

export function check(api) {
  const errors = [], notes = [];
  const vs = versions(api);
  if (!vs.length) return { errors: ['no version folder under ' + api], notes };
  vs.forEach((v, i) => {
    if (!v.released && i !== vs.length - 1) errors.push(`${v.version} has no manifest.json but is not the newest version: only the newest may be in progress`);
    for (const e of escapes(v.dir)) errors.push(`${v.version}/${e}`);
    if (!v.released) {
      const prev = vs.slice(0, i).filter((x) => x.released).at(-1);
      const d = prev ? diff(prev.dir, v.dir) : null;
      notes.push(`${v.version}: in progress` + (d ? ` (since ${prev.version}: ${d.changed.length} changed, ${d.added.length} added, ${d.removed.length} removed)` : ''));
      return;
    }
    let m;
    try { m = JSON.parse(readFileSync(join(v.dir, 'manifest.json'), 'utf8')); } catch { errors.push(`${v.version}: manifest.json is not valid JSON`); return; }
    if (m.version !== v.version || m.base !== v.path) errors.push(`${v.version}: manifest.json names ${m.version} at ${m.base}`);
    const listed = new Map((m.files || []).map((f) => [f.path, f]));
    for (const f of files(v.dir).filter((x) => x !== 'manifest.json')) {
      const want = listed.get(f);
      if (!want) { errors.push(`${v.version}/${f} was added after release: released versions never change, make a new version`); continue; }
      const b = readFileSync(join(v.dir, f));
      if (b.length !== want.bytes || sha256(b) !== want.sha256 || sri(b) !== want.sri) errors.push(`${v.version}/${f} changed after release (sha256 ${sha256(b).slice(0, 16)}, released as ${want.sha256.slice(0, 16)}): released versions never change, make a new version`);
      listed.delete(f);
    }
    for (const f of listed.keys()) errors.push(`${v.version}/${f} is missing: released versions never change`);
    notes.push(`${v.version}: released ${m.released}, ${m.files.length} files match the manifest`);
  });
  const newest = vs.at(-1), latest = join(api, 'latest');
  if (!existsSync(latest)) errors.push('latest/ is missing: run node tools/api-release.mjs sync');
  else {
    const d = diff(newest.dir, latest, () => false);
    if (!same(d)) errors.push(`latest/ is not a byte copy of ${newest.version} (${[...d.changed.map((f) => 'changed ' + f), ...d.added.map((f) => 'extra ' + f), ...d.removed.map((f) => 'missing ' + f)].slice(0, 6).join(', ')}): run node tools/api-release.mjs sync`);
    else notes.push(`latest/ = ${newest.version}`);
  }
  // index.json: what this tool would write, so a manifest that changed after release is caught here too.
  const idx = join(api, 'index.json');
  if (!existsSync(idx)) errors.push('index.json is missing: run node tools/api-release.mjs sync');
  else {
    const have = JSON.parse(readFileSync(idx, 'utf8'));
    for (const r of have.versions || []) {
      const v = vs.find((x) => x.version === r.version);
      if (r.manifest_sha256 && v?.released && sha256(readFileSync(join(v.dir, 'manifest.json'))) !== r.manifest_sha256) errors.push(`${r.version}/manifest.json changed after release: released versions never change`);
      if (r.status === 'released' && !v?.released) errors.push(`${r.version} was released but its folder or manifest is gone`);
    }
    if (JSON.stringify(have) !== JSON.stringify(indexFor(api))) errors.push('index.json is out of date: run node tools/api-release.mjs sync');
  }
  return { errors, notes };
}

export function sync(api) {
  const newest = versions(api).at(-1);
  if (!newest) throw Error('no version folder to copy');
  rmSync(join(api, 'latest'), { recursive: true, force: true });
  cpSync(newest.dir, join(api, 'latest'), { recursive: true });
  writeIndex(api);
  return newest.version;
}

const releaseNotes = (v, prev, d, text, date) => [
  `# ${v.version}${prev ? `, after ${prev.version}` : ''}`, '',
  `Released ${date}. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.`, '',
  '## What changed', '', text || '(none written)', '',
  ...(prev ? ['## Files', '', ...(same(d) ? ['No code or data file changed.'] : [
    ...d.changed.map((f) => `- changed: \`${f}\``), ...d.added.map((f) => `- added: \`${f}\``), ...d.removed.map((f) => `- removed: \`${f}\``)])] : []),
].join('\n') + '\n';

const securityNotes = (v, date, text) => [
  `# ${v.version}: security notes`, '', `Released ${date}.`, '',
  text || 'No security review is recorded for this version. Pin the exact folder and its integrity hashes (manifest.json); treat latest/ as a choice to take every change.',
  '', 'Report a problem with this version on the site\'s repository. A fix ships as a new version; this folder is never edited.', '',
].join('\n');

export function release(api, version, { notes = '', security = '', date = today() } = {}) {
  const vs = versions(api), v = vs.find((x) => x.version === version);
  if (!v) throw Error(`${version}: no such folder (start it first: node tools/api-release.mjs start ${version})`);
  if (v.released) throw Error(`${version} is already released: released versions never change`);
  if (v !== vs.at(-1)) throw Error(`${version} is not the newest version`);
  const bad = escapes(v.dir);
  if (bad.length) throw Error(bad.join('\n'));
  const prev = vs.filter((x) => x.released).at(-1);
  mkdirSync(join(v.dir, 'notes'), { recursive: true });
  writeFileSync(join(v.dir, 'notes/release.md'), releaseNotes(v, prev, prev ? diff(prev.dir, v.dir) : null, notes, date));
  writeFileSync(join(v.dir, 'notes/security.md'), securityNotes(v, date, security));
  writeFileSync(join(v.dir, 'manifest.json'), JSON.stringify(manifestFor(v.dir, v.version, v.path, date), null, 1) + '\n');
  sync(api);
}

export function start(api, version) {
  const n = parse(version);
  if (!n) throw Error(`${version}: a version is vMAJOR.MINOR, such as v0.3`);
  const vs = versions(api), from = vs.at(-1);
  if (vs.some((x) => x.version === version)) throw Error(`${version} exists already`);
  if (from && !from.released) throw Error(`${from.version} is still in progress: release it first`);
  if (from && (n[0] < from.n[0] || (n[0] === from.n[0] && n[1] <= from.n[1]))) throw Error(`${version} is not after ${from.version}`);
  const dir = join(api, `v${n[0]}`, version);
  mkdirSync(dirname(dir), { recursive: true });
  if (from) cpSync(from.dir, dir, { recursive: true });
  else mkdirSync(dir);
  rmSync(join(dir, 'manifest.json'), { force: true });
  rmSync(join(dir, 'notes'), { recursive: true, force: true });
  mkdirSync(join(dir, 'notes'));
  writeFileSync(join(dir, 'notes/release.md'), `# ${version}: in progress\n\nStarted ${today()}${from ? ` as a byte copy of ${from.version}` : ''}. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin ${from ? from.version : 'a released version'} for code that must not change.\n`);
  sync(api);
  return from?.version;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const api = resolve(opt('--api') || fileURLToPath(new URL('../site/api/', import.meta.url)));
  const notes = opt('--notes'), security = opt('--security'), date = opt('--date');
  const [cmd, version] = args;
  try {
    if (cmd === 'check') {
      const r = check(api);
      for (const n of r.notes) console.log('  ' + n);
      for (const e of r.errors) console.error('FAIL ' + e);
      if (r.errors.length) process.exit(1);
      console.log('api ok');
    } else if (cmd === 'sync') console.log(`latest/ = ${sync(api)}`);
    else if (cmd === 'release') { release(api, version, { notes, security, date: date || today() }); console.log(`${version} released and frozen; latest/ updated`); }
    else if (cmd === 'start') { const from = start(api, version); console.log(`${version} started${from ? ' from ' + from : ''}; latest/ = ${version}`); }
    else { console.error('usage: node tools/api-release.mjs check | sync | release vN.M --notes "..." | start vN.M  [--api dir]'); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
