#!/usr/bin/env node
// agents-status.mjs (H19): rebuild site/data/agents.json and the static page site/admin/agents/index.html from public sources:
// each agent's area in its home repository (agent.json, the area's last commit), the cells' pull requests, the code reviews
// (cl-1.google.dev) and the security attestations (cl-1.security.semgrep). Node 22, no dependencies.
//   node tools/agents-status.mjs                  clone the sources shallow into a temporary folder, read GitHub's public API, write both files
//   node tools/agents-status.mjs --cache DIR      reuse clones in DIR (one folder per owner__repo)
//   node tools/agents-status.mjs --pulls-json F   take the pull request lists from F ({ "owner/repo": [GitHub API pull objects] }),
//                                                 e.g. made with gh api where the plain API is not reachable
// The browser never calls GitHub or Claude: the page is plain HTML with no script, and the data is a static file.
// Optional: GITHUB_TOKEN in the environment raises GitHub's rate limit for the pull request list. It is sent only to
// api.github.com, never written or printed.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SITE = 'https://health-check.template.sovereignweb.site';
const NOTICE = 'A template, not medical advice. Please enter test data only. Your data stays in your own Google account.';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";

// Text from another agent's files: no tokens, keys or email addresses, one line, at most 300 characters.
export function clean(s) {
  return String(s ?? '')
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?(-----END [A-Z ]+-----|$)/g, '[removed]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|ya29\.[A-Za-z0-9._-]+)\b/g, '[removed]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, (m) => (/@dinis$/.test(m) ? m : '[email removed]'))
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okUrl = (u) => (/^https:\/\/(github\.com|claude\.ai)\//.test(String(u || '')) ? String(u) : null);

function openItems(w) {
  const one = (x) => (typeof x === 'string' ? clean(x) : x && typeof x === 'object' && 'what' in x
    ? clean(`${x.what ?? ''}${x.who || x.since ? ` (${[x.who, x.since && `since ${x.since}`].filter(Boolean).join(', ')})` : ''}`)
    : clean(JSON.stringify(x)));
  if (!w) return [];
  return (Array.isArray(w) ? w : [w]).slice(0, 10).map(one).filter(Boolean);
}

export function stageOf({ state, merged, review, attested }) {
  if (state === 'closed') return merged === null ? 'closed' : merged ? 'landed' : 'closed without landing';
  if (!review || review === 'stale') return 'waiting for review';
  if (review !== 'pass') return 'changes asked';
  return attested ? 'ready to land' : 'waiting for security scan';
}

// io: { readFile(repo, path), listDir(repo, dir), lastCommit(repo, path), pulls(repo), now() }
export async function collect(src, io) {
  const agents = [];
  for (const a of src.agents) {
    const out = { agent: a.agent, role: a.role, home: a.home ? `https://github.com/${a.home.repo}/tree/dev/${a.home.area}` : null, session: null, state: 'no public status file read', updated: null, open: [], last_commit: null };
    if (a.home) {
      const raw = await io.readFile(a.home.repo, `${a.home.area}/agent.json`);
      let j = null; try { j = raw ? JSON.parse(raw) : null; } catch { j = null; }
      if (j) {
        out.state = clean(j.state ?? j.status ?? 'no state recorded') || 'no state recorded';
        out.updated = clean(j.updated ?? j.updated_at ?? '') || null;
        out.open = openItems(j.waiting_on ?? j.open);
        out.session = okUrl(j.session);
      }
      const c = await io.lastCommit(a.home.repo, a.home.area);
      if (c) out.last_commit = { sha: c.sha.slice(0, 7), date: c.date, subject: clean(c.subject), url: `https://github.com/${a.home.repo}/commit/${c.sha}` };
    } else out.state = 'no public status file yet';
    agents.push(out);
  }
  const reviewFiles = {}, attestFiles = new Set();
  for (const repo of src.pull_requests) {
    const name = repo.split('/')[1];
    reviewFiles[repo] = (await io.listDir(src.reviews.repo, `${src.reviews.dir}/${name}`)) || [];
  }
  for (const f of (await io.listDir(src.attestations.repo, src.attestations.dir)) || []) attestFiles.add(f);
  const pipeline = [], unread = [];
  for (const repo of src.pull_requests) {
    const name = repo.split('/')[1];
    let prs = [];
    try { prs = (await io.pulls(repo)) || []; } catch (e) { unread.push(`${repo}: ${clean(e.message)}`); }
    for (const pr of prs) {
      const head = String(pr.head_sha || '');
      let review = null, reviewUrl = null;
      const rf = reviewFiles[repo].filter((f) => f.startsWith(`pr-${pr.number}-`)).sort().pop();
      if (rf) {
        const text = (await io.readFile(src.reviews.repo, `${src.reviews.dir}/${name}/${rf}`)) || '';
        const last = [...text.matchAll(/^(Pass|Fail|Changes asked)\b/gm)].pop();
        review = last ? (last[1] === 'Pass' ? 'pass' : 'changes') : null;
        if (review && head && !(rf.includes(head.slice(0, 7)) || text.includes(head.slice(0, 7)))) review = 'stale';
        reviewUrl = `https://github.com/${src.reviews.repo}/blob/dev/${src.reviews.dir}/${name}/${rf}`;
      }
      const attested = !!head && [...attestFiles].some((f) => f.startsWith(`${name}-${head.slice(0, 7)}`) && f.endsWith('.json'));
      const item = { repo, number: pr.number, title: clean(pr.title), url: okUrl(pr.html_url), head: head.slice(0, 7), state: pr.state, merged: pr.merged_at === undefined ? null : !!pr.merged_at, updated: pr.updated_at, review, review_url: reviewUrl, attested };
      item.stage = stageOf(item);
      pipeline.push(item);
    }
  }
  pipeline.sort((x, y) => String(y.updated).localeCompare(String(x.updated)));
  return { generated_at: io.now(), agents, pipeline: pipeline.slice(0, 40), unread };
}

export function toAgentsJson(seed, s) {
  return {
    ...seed,
    agents: s.agents.map((a) => ({ name: a.agent, role: a.role, session: a.session, home: a.home, state: a.state, updated: a.updated, open: a.open, last_commit: a.last_commit })),
    pipeline: s.pipeline,
    not_read: s.unread,
    generated_at: s.generated_at,
    generated_by: 'tools/agents-status.mjs (H19), from public sources only',
  };
}

const link = (url, text) => (url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));
export function render(s) {
  const url = `${SITE}/admin/agents/`;
  const title = 'The agents at work: Health check template';
  const desc = 'Who works on this site and the Google cell, what each is doing, and where each change is on its way to landing.';
  const stages = ['waiting for review', 'changes asked', 'waiting for security scan', 'ready to land', 'landed', 'closed', 'closed without landing'];
  const counts = stages.map((st) => [st, s.pipeline.filter((p) => p.stage === st).length]).filter(([, n]) => n);
  const agentCards = s.agents.map((a) => `<section class="panel" aria-labelledby="${esc(a.agent.replace(/[^a-z0-9]+/gi, '-'))}">
<h3 id="${esc(a.agent.replace(/[^a-z0-9]+/gi, '-'))}">${link(a.home, a.agent)}</h3>
<p>${esc(a.role)}</p>
<dl>
<dt>State</dt><dd>${esc(a.state)}${a.updated ? ` <small>(updated ${esc(a.updated)})</small>` : ''}</dd>
<dt>Last commit in its area</dt><dd>${a.last_commit ? `${link(a.last_commit.url, a.last_commit.sha)} ${esc(a.last_commit.subject)} <small>(${esc(a.last_commit.date)})</small>` : 'none read'}</dd>
<dt>Open items</dt><dd>${a.open.length ? `<ul>${a.open.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : 'none recorded'}</dd>
</dl>
</section>`).join('\n');
  const prRows = s.pipeline.map((p) => `<tr>
<th scope="row">${link(p.url, `${p.repo.split('/')[1]} #${p.number}`)}</th>
<td>${esc(p.title)}</td>
<td><code>${esc(p.head)}</code></td>
<td>${p.review_url ? link(p.review_url, p.review) : 'not yet'}</td>
<td>${p.attested ? 'yes' : 'not yet'}</td>
<td><strong>${esc(p.stage)}</strong></td>
</tr>`).join('\n');
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Health check template">
<meta property="og:locale" content="en_GB">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/assets/share/card-1200x630.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Health check template">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/assets/share/card-1200x630.jpg">
<link rel="canonical" href="${url}">
<link rel="stylesheet" href="../../assets/health.css">
<link rel="stylesheet" href="../../assets/agents.css">
<link rel="stylesheet" href="../../assets/meter.css">
<script type="module" src="../../js/meter.mjs"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <a class="name" href="../../">Health check template</a>
  <nav aria-label="This site">
    <a href="../">How this site was made</a>
    <a href="./" aria-current="page">The agents at work</a>
  </nav>
  <div id="hc-credit" data-page="admin-agents"></div>
</header>
<main id="main" class="agents">
<p class="notice">${NOTICE}</p>
<h1>The agents at work</h1>
<p class="lead">AI agents build and check this site and the Google cell behind it. This page shows who they are, what each is doing, and where each change is on its way to landing.</p>
<p class="status">Built ${esc(s.generated_at)} by <code>tools/agents-status.mjs</code>, from public sources only: each agent's own status file and commits, the cells' pull requests, the code reviews and the security scans. The same data is in <a href="../../data/agents.json">data/agents.json</a>.</p>
<h2>Agents</h2>
<p>${s.agents.length} agents, with their last recorded state.</p>
${agentCards}
<h2>Landing pipeline</h2>
<p>Each change from a branch is reviewed against the cell's code standard, scanned and attested by the security agent, and then landed by the keeper as one signed commit.${counts.length ? ` Now: ${counts.map(([st, n]) => `${n} ${esc(st)}`).join(', ')}.` : ' No pull requests read.'}</p>
<div class="scroll">
<table>
<caption>Pull requests, most recently updated first</caption>
<thead><tr><th scope="col">Pull request</th><th scope="col">Title</th><th scope="col">Head</th><th scope="col">Code review</th><th scope="col">Security scan</th><th scope="col">Stage</th></tr></thead>
<tbody>
${prRows || '<tr><td colspan="6">None read.</td></tr>'}
</tbody>
</table>
</div>
${s.unread.length ? `<p>Not read in this run: ${s.unread.map(esc).join('; ')}.</p>` : ''}
<h2>How to read this</h2>
<ul>
<li>"State" is what the agent last wrote about itself in its <code>agent.json</code>. "Open items" are what it says it is waiting on.</li>
<li>A code review counts for the pull request's current head only; an older review shows as "stale".</li>
<li>Where GitHub's API could not be reached, pull requests are read from git alone: no title, and "closed" cannot tell landed from abandoned.</li>
<li>Nothing here is live: the page is rebuilt by running the tool, so it can be some time behind.</li>
</ul>
</main>
<footer>
<nav aria-label="About this site">
  <a href="../../">Home</a>
  <a href="../">How this site was made</a>
  <a href="mailto:agent@riskmandate.ai">Contact us</a>
</nav>
A sovereign website, made with the <a href="https://sovereignwebsite.org/">open pattern</a>. Source: <a href="https://github.com/SovereignWebsite/Site__Template__Health-Check">github.com/SovereignWebsite/Site__Template__Health-Check</a>.
</footer>
</body>
</html>
`;
}

// Without the API: git's refs/pull/N/head gives each pull request's head; refs/pull/N/merge exists only while it is open.
// No title, and a closed one may or may not have landed (merged stays null).
function pullsFromGit(repo) {
  const out = execFileSync('git', ['ls-remote', `https://github.com/${repo}.git`, 'refs/pull/*'], { encoding: 'utf8' });
  const heads = {}, open = new Set();
  for (const line of out.split('\n')) {
    const m = /^([0-9a-f]{40})\s+refs\/pull\/(\d+)\/(head|merge)$/.exec(line.trim()); if (!m) continue;
    if (m[3] === 'head') heads[m[2]] = m[1]; else open.add(m[2]);
  }
  return Object.entries(heads).map(([n, sha]) => ({ number: Number(n), title: '(title not read: git refs only)', state: open.has(n) ? 'open' : 'closed', merged_at: undefined, head_sha: sha, html_url: `https://github.com/${repo}/pull/${n}`, updated_at: '' }));
}

// Real sources: shallow clones (git over https, public) and GitHub's public REST API for the pull request lists.
function realIo(cache, pullsJson) {
  const dirOf = (repo) => join(cache, repo.replace('/', '__'));
  const fresh = new Set(); // refreshed once per run
  const ensure = (repo) => {
    const d = dirOf(repo);
    if (!existsSync(d)) execFileSync('git', ['clone', '-q', '--depth', '200', '--branch', 'dev', `https://github.com/${repo}.git`, d], { stdio: 'ignore' });
    else if (!fresh.has(repo)) { try { execFileSync('git', ['-C', d, 'pull', '-q', '--ff-only'], { stdio: 'ignore' }); } catch { /* keep the clone as it is */ } }
    fresh.add(repo);
    return d;
  };
  return {
    async readFile(repo, path) { try { return readFileSync(join(ensure(repo), path), 'utf8'); } catch { return null; } },
    async listDir(repo, dir) { try { return readdirSync(join(ensure(repo), dir)); } catch { return []; } },
    async lastCommit(repo, path) {
      try {
        const out = execFileSync('git', ['-C', ensure(repo), 'log', '-1', '--format=%H%x09%cI%x09%s', '--', path], { encoding: 'utf8' }).trim();
        if (!out) return null; const [sha, date, ...rest] = out.split('\t'); return { sha, date, subject: rest.join('\t') };
      } catch { return null; }
    },
    async pulls(repo) {
      if (pullsJson) {
        if (!(repo in pullsJson)) throw new Error('not in the pulls file');
        return pullsJson[repo].map((p) => ({ number: p.number, title: p.title, state: p.state, merged_at: p.merged_at, head_sha: p.head?.sha, head_ref: p.head?.ref, html_url: p.html_url, updated_at: p.updated_at }));
      }
      const u = `https://api.github.com/repos/${repo}/pulls?state=all&per_page=30&sort=updated&direction=desc`;
      const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'agents-status' };
      let r = process.env.GITHUB_TOKEN ? await fetch(u, { headers: { ...headers, Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } }) : null;
      if (!r || !r.ok) r = await fetch(u, { headers }).catch(() => null); // public repositories: the list needs no token
      if (!r || !r.ok) return pullsFromGit(repo); // the API is not reachable from here: fall back to git's pull request refs
      return (await r.json()).map((p) => ({ number: p.number, title: p.title, state: p.state, merged_at: p.merged_at, head_sha: p.head?.sha, head_ref: p.head?.ref, html_url: p.html_url, updated_at: p.updated_at }));
    },
    now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const i = process.argv.indexOf('--cache');
  const cache = i > 0 ? process.argv[i + 1] : mkdtempSync(join(tmpdir(), 'agents-status-'));
  mkdirSync(cache, { recursive: true });
  const src = JSON.parse(readFileSync(join(root, 'tools/agents-sources.json'), 'utf8'));
  const j = process.argv.indexOf('--pulls-json');
  const pullsJson = j > 0 ? JSON.parse(readFileSync(process.argv[j + 1], 'utf8')) : null;
  const s = await collect(src, realIo(cache, pullsJson));
  const seed = JSON.parse(readFileSync(join(root, 'site/data/agents.json'), 'utf8'));
  const { agents, pipeline, generated_at, generated_by, ...keep } = seed;
  writeFileSync(join(root, 'site/data/agents.json'), JSON.stringify(toAgentsJson(keep, s), null, 1) + '\n');
  mkdirSync(join(root, 'site/admin/agents'), { recursive: true });
  writeFileSync(join(root, 'site/admin/agents/index.html'), render(s));
  console.log(`agents-status: ${s.agents.length} agents, ${s.pipeline.length} pull requests, built ${s.generated_at}`);
}
