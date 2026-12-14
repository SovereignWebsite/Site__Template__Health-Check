#!/usr/bin/env node
// agents-status.mjs: rebuild site/data/agents.json and the agent observatory, site/admin/agents/index.html, from public
// sources only. Every agent that works, or worked, on this site: its generations and keys, its commits, reviews, scans
// and pull requests, and a timeline of all of it. Node 22, no dependencies. Run locally; commit the two files.
//   node tools/agents-status.mjs              shallow, sparse clones of the other sources into a temporary folder
//   node tools/agents-status.mjs --cache DIR  reuse clones in DIR (one folder per owner__repo)
// Sources: this repository's history (signatures checked against site/keys, trailers Agent:, Co-authored-by:, PR:),
// site/keys and site/keys/retired (generations, fingerprints, sessions), docs/keeper/*/ (agent.json, now.md), the pull
// request heads and branches of this repository (git refs), the code reviews in Site__Agent__Dev, the Semgrep
// attestations in Site__Platform__Semgrep and each agent's own agent.json in its home area. No GitHub API, no token.
// The browser never calls GitHub or Claude: the page is static HTML, its one script filters what is already on it.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SITE = 'https://health-check.template.sovereignweb.site';
const GH = 'https://github.com/';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";

// Text from another agent's files: no tokens, keys or email addresses, one line, bounded.
export function clean(s, max = 300) {
  return String(s ?? '')
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?(-----END [A-Z ]+-----|$)/g, '[removed]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|ya29\.[A-Za-z0-9._-]+|GOCSPX[-][A-Za-z0-9_-]{20,})\b/g, '[removed]')
    .replace(/\btrig_[A-Za-z0-9]{8,}\b/g, '[scheduled task]')
    .replace(/\benv_[A-Za-z0-9]{8,}\b/g, '[environment]')
    .replace(/(?:https:\/\/claude\.ai\/code\/)?\bsession_[A-Za-z0-9]{8,}\b/g, 'its session') // in the key file it links to (HC55-2)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[email removed]')
    .replace(/\u2014/g, ':')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okUrl = (u) => (/^https:\/\/(github\.com|claude\.ai)\//.test(String(u || '')) ? String(u) : null);

// Agent names: cl-1.google.dev@dinis, cg-1.design, agenticcells-site-factory[bot]. The id drops the @owner part.
const AGENT_RE = /^(?:cl|cg)-\d+\.[a-z0-9][a-z0-9.-]*[a-z0-9](?:@[a-z0-9-]+)?$/;
export const idOf = (name) => String(name || '').trim().replace(/@[a-z0-9-]+$/, '');
const isAgentName = (s) => AGENT_RE.test(String(s || '').trim()) || /\[bot\]$/.test(String(s || '').trim());
const providerOf = (id) => (id.startsWith('cl-') ? 'Claude' : id.startsWith('cg-') ? 'ChatGPT' : /\[bot\]$/.test(id) ? 'GitHub app' : 'unknown');
const accountOf = (id) => (/^(cl|cg)-\d+/.exec(id) || [null])[0];

export function trailers(body) {
  const t = { agent: [], coauthors: [], pr: [] };
  for (const line of String(body || '').split('\n')) {
    let m;
    if ((m = /^Agent:\s*(.+)$/.exec(line))) t.agent.push(m[1].trim());
    else if ((m = /^Co-authored-by:\s*([^<]+?)\s*(<[^>]*>)?\s*$/i.exec(line))) t.coauthors.push(m[1].trim());
    else if ((m = /^PR:\s*https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)\s*$/.exec(line))) t.pr.push(Number(m[1]));
  }
  return t;
}
// The pull requests a commit lands: PR: trailers, or "(... PR #12, includes #11)" at the end of the subject.
export function landedPrs(subject, t) {
  const out = new Set(t.pr);
  const m = /\(([^()]*?)\bPR #(\d+)(?:, includes #(\d+))?\)\s*$/.exec(subject || '');
  if (m && !/\breview\b/i.test(m[1])) { out.add(Number(m[2])); if (m[3]) out.add(Number(m[3])); }
  return [...out].sort((a, b) => a - b);
}
// Agents named in a commit message, other than in its trailers and key file names.
export function mentions(body) {
  const text = String(body || '').split('\n').filter((l) => !/^(Agent|Co-authored-by|Claude-Session):/i.test(l)).join('\n');
  const out = new Set();
  for (const m of text.matchAll(/\b((?:cl|cg)-\d+(?:\.[a-z][a-z0-9-]*)+)/g)) {
    const n = m[1].replace(/-gen\d+$/, '');
    if (/\.json$/.test(n) || text.slice(m.index + m[1].length).startsWith('.json')) continue;
    if (/-gen\d/.test(m[1])) continue;
    out.add(n);
  }
  return [...out];
}

export function reviewInfo(file, text) {
  const t = String(text || '');
  const NAME = String.raw`\s*\**\s*((?:cl|cg)-\d+\.[a-z0-9.-]*[a-z0-9](?:@[a-z0-9-]+)?)(?:\s+gen\s*(\d+))?`;
  const who = new RegExp('Reviewer:' + NAME, 'i').exec(t) || new RegExp(String.raw`^Reviewed\b[^\n]*?\bby` + NAME, 'im').exec(t);
  const head = /^#\s+(.+)$/m.exec(t);
  const title = head ? head[1] : '';
  const v = /verdict[\s*:#]*([^\n]*\n?[^\n]*)/i.exec(t);
  const pick = (x) => (x ? /\b(pass(?:es|ed)?|fail(?:s|ed)?|changes asked|blocked)\b/i.exec(x) : null);
  const word = pick(v && v[1]) || pick((/:\s*([^:]+)$/.exec(title) || [])[1]) || pick((/^(Pass|Fail|Changes asked)\b.*$/m.exec(t) || [])[0]) || (/^No findings\b/m.test(t) ? ['', 'pass'] : null);
  const verdict = word ? (/^pass/i.test(word[1]) ? 'pass' : /^fail/i.test(word[1]) ? 'fail' : 'changes') : 'see record';
  const pr = /^pr-(\d+)-/.exec(file);
  const range = /([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})/.exec(file) || /\b([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})\b/.exec(title);
  const shas = [...file.replace(/\.md$/, '').matchAll(/(?:^|[-.])([0-9a-f]{7,40})(?=$|[-.])/g)].map((m) => m[1]);
  return { reviewer: who ? who[1] : null, gen: who && who[2] ? Number(who[2]) : null, title: title ? clean(title.replace(/^Review:\s*/i, '').replace(/^(?:SovereignWebsite\/)?Site__Template__Health-Check\s*/, ''), 200) || file : file, verdict, pr: pr ? Number(pr[1]) : null, range: range ? [range[1], range[2]] : null, shas };
}

const emptyAgent = (id) => ({
  id, name: id, provider: providerOf(id), account: accountOf(id), role: '', relations: [], status: 'mentioned', status_text: '',
  state: null, updated: null, open: [], home: null, record: null, key_file: null, generations: [],
  counts: { commits: 0, co_authored: 0, landed_for_others: 0, reviews: 0, scans: 0, pull_requests: 0, pull_requests_landed: 0, mentions: 0 },
  first: null, last: null, latest: null, note: null,
});

export const iso = (t) => { const d = new Date(t); return t && !Number.isNaN(+d) ? d.toISOString().replace(/\.\d{3}Z$/, 'Z') : null; };
const shortSha = (s) => String(s || '').slice(0, 7);
const commitUrl = (repo, sha) => `${GH}${repo}/commit/${sha}`;
const touch = (a, t, what) => {
  if (!t) return;
  if (!a.first || t < a.first) a.first = t;
  if (!a.last || t > a.last) { a.last = t; a.latest = what || a.latest; }
};

// io: keys(), keeper(), commits(), revList(a, b), pulls(), isAncestor(sha), reviews(), attestations(), readFile(repo, path), now()
export async function collect(src, io) {
  const repo = src.repo;
  const notRead = [];
  const agents = new Map();
  const get = (name) => {
    const id = idOf(name);
    if (!agents.has(id)) agents.set(id, emptyAgent(id));
    const a = agents.get(id);
    if (/@/.test(name) && a.name === id) a.name = String(name).trim();
    return a;
  };
  const rel = (a, r) => { if (!a.relations.includes(r)) a.relations.push(r); };

  // 1. Keys: one file per generation. The active file is the generation after the last retired one.
  const keyFiles = (await io.keys()) || [];
  const signers = new Map(); // principal (file name without .json) -> { agent id, gen }
  const byAgent = {};
  for (const k of keyFiles) {
    const j = k.json || {}; if (!j.agent) continue;
    const base = basename(k.path).replace(/\.json$/, '');
    const g = /-gen(\d+)$/.exec(base);
    (byAgent[idOf(j.agent)] ||= []).push({ k, j, base, gen: g ? Number(g[1]) : null });
  }
  for (const [id, list] of Object.entries(byAgent)) {
    const a = get(list[0].j.agent);
    const maxRetired = Math.max(0, ...list.filter((x) => x.gen).map((x) => x.gen));
    for (const x of list) {
      const gen = x.gen ?? maxRetired + 1;
      const active = x.j.status === 'active' && !x.k.path.includes('/retired/');
      a.generations.push({
        gen, status: active ? 'active' : 'retired', fingerprint: clean(x.j.fingerprint, 40),
        signing_fingerprint: clean(x.j.signing_fingerprint, 40), key_file: x.k.path, key_url: `${GH}${repo}/blob/dev/${x.k.path}`,
        note: x.j.retired ? clean(x.j.retired, 600) : null, commits: 0, reviews: 0, first: null, last: null,
      });
      signers.set(x.base, { id, gen });
      if (active) a.key_file = x.k.path; // sessions stay in the key file it links to (review HC55-2)
      for (const m of String(x.j.retired || '').matchAll(/started by ((?:cl|cg)-\d+\.[a-z0-9.-]*[a-z0-9])/g)) rel(get(m[1]), 'started a generation');
    }
    a.generations.sort((p, q) => p.gen - q.gen);
  }

  // 2. Roles and home areas from the sources file.
  for (const s of src.agents || []) {
    const a = get(s.agent);
    a.role = clean(s.role, 400);
    if (s.home) a.home = { repo: s.home.repo, area: s.home.area, url: `${GH}${s.home.repo}/tree/dev/${s.home.area}` };
  }

  // 3. Keeper records in this repository.
  for (const k of (await io.keeper()) || []) {
    const j = k.agent || {}; if (!j.agent) continue;
    const a = get(j.agent);
    rel(a, 'keeper');
    a.record = { url: `${GH}${repo}/tree/dev/${k.dir}`, now_url: k.now ? `${GH}${repo}/blob/dev/${k.dir}/now.md` : null };
    if (!a.role) a.role = clean(j.project || j.role, 400);
    a.state = clean(j.state) || a.state;
    const items = Array.isArray(j.waiting_on) ? j.waiting_on : j.waiting_on ? [j.waiting_on] : [];
    a.open = items.slice(0, 10).map((x) => (typeof x === 'string' ? clean(x) : clean(`${x.what ?? ''}${x.who || x.since ? ` (${[x.who, x.since && `since ${x.since}`].filter(Boolean).join(', ')})` : ''}`))).filter(Boolean);
    const h = /^##\s+(\d{4}-\d\d-\d\dT[\d:]+Z)/m.exec(k.now || '');
    if (h) { a.updated = h[1]; const b = /^##[^\n]*\n+- (.+)$/m.exec(k.now); if (b) { const t = clean(b[1], 2000); a.note = t.length > 240 ? t.slice(0, 240).replace(/\s+\S*$/, '') + ' (more in now.md)' : t; } }
    if (j.started) touch(a, iso(j.started));
    if (j.conductor) rel(get(String(j.conductor).split(/\s/)[0]), 'conducts the keeper');
    if (j.started_by?.agent) rel(get(j.started_by.agent), 'started the keeper');
    for (const m of Array.isArray(j.team) ? j.team : []) {
      const n = String(m.agent || '').split(/\s/)[0];
      if (isAgentName(n)) rel(get(n), `in the keeper's team: ${clean(m.role, 80)}`);
    }
  }

  // 4. Commits on dev: who signed each, who co-wrote it, which pull requests it landed, which agents it names.
  const commits = [];
  for (const c0 of (await io.commits()) || []) {
    const c = { ...c0, date: iso(c0.date) };
    const t = trailers(c.body);
    const s = c.signer ? signers.get(c.signer) : null;
    let id = null, gen = null, how = 'none';
    if (s && c.sig === 'G') { id = s.id; gen = s.gen; how = 'signature'; }
    else if (t.agent.length && isAgentName(t.agent[0].replace(/\s*\(.*\)$/, ''))) { id = idOf(t.agent[0].replace(/\s*\(.*\)$/, '')); how = 'trailer'; }
    else if (/\[bot\]$/.test(c.author)) { id = c.author; how = 'author'; }
    const co = [...new Set(t.coauthors.filter(isAgentName).map(idOf))].filter((x) => x !== id);
    const prs = landedPrs(c.subject, t);
    const named = mentions(c.body).filter((x) => x !== id && !co.includes(x));
    const row = { sha: c.sha, date: c.date, subject: clean(c.subject, 240), agent: id, gen, attributed_by: how, signed: c.sig === 'G', co_authors: co, landed_prs: prs, mentions: named, reviews: [], scans: [], url: commitUrl(repo, c.sha) };
    commits.push(row);
    const what = { sha: shortSha(c.sha), date: c.date, text: row.subject, url: row.url };
    if (id) {
      const a = get(t.agent.find((x) => idOf(x) === id) || id);
      a.counts.commits++; rel(a, 'commits'); touch(a, c.date, what);
      if (gen) { const g = a.generations.find((x) => x.gen === gen); if (g) { g.commits++; if (!g.first || c.date < g.first) g.first = c.date; if (!g.last || c.date > g.last) g.last = c.date; } }
      if (co.length) a.counts.landed_for_others++;
    }
    for (const x of co) { const a = get(t.coauthors.find((n) => idOf(n) === x) || x); a.counts.co_authored++; rel(a, 'co-wrote commits'); touch(a, c.date, what); }
    for (const x of named) { const a = get(x); a.counts.mentions++; if (!a.relations.length) rel(a, 'named in commit messages'); }
  }
  const bySha = (sha) => commits.find((c) => c.sha.startsWith(sha) || sha.startsWith(c.sha));
  const cover = async (from, to) => {
    if (from) { const list = (await io.revList(from, to)) || []; if (list.length) return list.map(bySha).filter(Boolean); }
    const one = bySha(to); return one ? [one] : [];
  };

  // 5. Pull requests: their heads and branches from git refs; landed when a dev commit lands them or holds the head.
  const branchAgents = src.branch_agents || {};
  const pulls = [];
  let prList = [];
  try { prList = (await io.pulls()) || []; } catch (e) { notRead.push(`pull request refs: ${clean(e.message, 120)}`); }
  for (const p of prList.sort((x, y) => x.number - y.number)) {
    const prefix = Object.keys(branchAgents).find((b) => String(p.branch || '').startsWith(b));
    const agent = prefix ? branchAgents[prefix] : isAgentName(p.head_author) ? idOf(p.head_author) : null;
    let landing = commits.find((c) => c.landed_prs.includes(p.number));
    let how = landing ? 'landed by the keeper as one signed commit' : null;
    if (!landing && p.head && (await io.isAncestor(p.head))) { landing = bySha(p.head); how = landing ? 'its head is on dev' : null; }
    const item = {
      number: p.number, url: `${GH}${repo}/pull/${p.number}`, agent, branch: p.branch ? clean(p.branch, 120) : null,
      head: shortSha(p.head), head_date: iso(p.head_date), head_subject: clean(p.head_subject, 200),
      landed: landing ? { sha: landing.sha, date: landing.date, subject: landing.subject, by: landing.agent, url: landing.url, how } : null,
      reviews: [], scans: [],
    };
    pulls.push(item);
    if (agent) {
      const a = get(agent);
      a.counts.pull_requests++; rel(a, 'pull requests');
      if (landing) a.counts.pull_requests_landed++;
      touch(a, p.head_date, { sha: item.head, date: p.head_date, text: `PR #${p.number}: ${item.head_subject}`, url: item.url });
    }
  }
  const seen = new Set(pulls.map((p) => p.number));
  const maxPr = Math.max(0, ...seen);
  const missing = []; for (let n = 1; n < maxPr; n++) if (!seen.has(n)) missing.push(n);
  if (missing.length) notRead.push(`pull request numbers with no ref in the repository (not listed): ${missing.map((n) => '#' + n).join(', ')}`);

  // 6. Code reviews (Site__Agent__Dev): one file per review; the reviewer and generation from its own header.
  const reviews = [];
  let rv = [];
  try { rv = (await io.reviews()) || []; } catch (e) { notRead.push(`code reviews: ${clean(e.message, 120)}`); }
  for (const r of rv) {
    const info = reviewInfo(r.file, r.text);
    const reviewer = info.reviewer || (isAgentName(r.agent) ? r.agent : null);
    const item = { id: r.file.replace(/\.md$/, ''), file: r.file, url: `${GH}${src.reviews.repo}/blob/dev/${src.reviews.dir}/${r.file}`, date: iso(r.date), reviewer: reviewer ? idOf(reviewer) : null, gen: info.gen, verdict: info.verdict, title: info.title, pr: info.pr, commits: [] };
    const hit = info.range ? await cover(info.range[0], info.range[1]) : (await Promise.all(info.shas.map((s) => cover(null, s)))).flat();
    for (const c of hit) { if (!c.reviews.includes(item.id)) c.reviews.push(item.id); if (!item.commits.includes(c.sha)) item.commits.push(c.sha); }
    if (info.pr) { const p = pulls.find((x) => x.number === info.pr); if (p) { p.reviews.push(item.id); if (p.landed) { const c = bySha(p.landed.sha); if (c && !c.reviews.includes(item.id)) c.reviews.push(item.id); } } }
    item.commits = item.commits.map(shortSha);
    reviews.push(item);
    if (reviewer) { const a = get(reviewer); a.counts.reviews++; const g = a.generations.find((x) => x.gen === info.gen); if (g) g.reviews++; rel(a, 'code reviews'); touch(a, item.date, { sha: null, date: item.date, text: `Review: ${item.title}`, url: item.url }); }
  }
  reviews.sort((x, y) => String(y.date).localeCompare(String(x.date)));

  // 7. Security scans (Site__Platform__Semgrep): signed attestations naming this repository.
  const scans = [];
  let at = [];
  try { at = (await io.attestations()) || []; } catch (e) { notRead.push(`attestations: ${clean(e.message, 120)}`); }
  for (const x of at) {
    const j = x.json || {}; if (j.repository !== repo || !j.commit) continue;
    const pr = /-PR(\d+)-/.exec(x.path);
    const item = { id: basename(x.path).replace(/\.json$/, ''), url: `${GH}${src.attestations.repo}/blob/dev/${x.path}`, date: iso(j.scanned_at) || iso(x.date), signer: j.signer ? idOf(j.signer) : null, verdict: clean(j.verdict, 40) || 'see record', commit: shortSha(j.commit), base: j.base?.commit ? shortSha(j.base.commit) : null, pr: pr ? Number(pr[1]) : null, open: Number.isFinite(j.counts?.open) ? j.counts.open : null, commits: [] };
    const hit = await cover(j.base?.commit || null, j.commit);
    for (const c of hit) { if (!c.scans.includes(item.id)) c.scans.push(item.id); item.commits.push(shortSha(c.sha)); }
    if (item.pr) { const p = pulls.find((q) => q.number === item.pr); if (p) p.scans.push(item.id); }
    scans.push(item);
    if (item.signer) { const a = get(item.signer); a.counts.scans++; rel(a, 'security scans'); touch(a, item.date, { sha: item.commit, date: item.date, text: `Scan of ${item.commit}${item.base ? ` (since ${item.base})` : ''}: ${item.verdict}`, url: item.url }); }
  }
  scans.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  for (const p of pulls) {
    const c = p.landed && bySha(p.landed.sha); if (!c) continue;
    for (const id of c.reviews) if (!p.reviews.includes(id)) p.reviews.push(id);
    for (const id of c.scans) if (!p.scans.includes(id)) p.scans.push(id);
  }

  // 8. Each agent's own status file in its home area, where it has one.
  for (const a of agents.values()) {
    if (!a.home) continue;
    const raw = await io.readFile(a.home.repo, `${a.home.area}/agent.json`);
    let j = null; try { j = raw ? JSON.parse(raw) : null; } catch { j = null; }
    if (!j) { notRead.push(`${a.id}: no agent.json read in ${a.home.repo}`); continue; }
    a.state = clean(j.state ?? j.status ?? '') || a.state;
    a.updated = clean(j.updated ?? j.updated_at ?? '', 40) || a.updated;
    const w = j.waiting_on ?? j.open; const items = Array.isArray(w) ? w : w ? [w] : [];
    if (!a.open.length) a.open = items.slice(0, 10).map((x) => (typeof x === 'string' ? clean(x) : x && typeof x === 'object' && 'what' in x ? clean(`${x.what ?? ''}${x.who || x.since ? ` (${[x.who, x.since && `since ${x.since}`].filter(Boolean).join(', ')})` : ''}`) : clean(JSON.stringify(x)))).filter(Boolean);
  }

  // 9. Status of each agent, from what the records show.
  for (const a of agents.values()) {
    const active = a.generations.find((g) => g.status === 'active');
    if (active) { a.status = 'active'; a.status_text = `active, generation ${active.gen}`; }
    else if (a.generations.length) { a.status = 'retired'; a.status_text = `all ${a.generations.length} generations retired`; }
    else if (a.relations.includes('keeper')) { a.status = 'active'; a.status_text = 'active'; }
    else if (a.provider === 'GitHub app') { a.status = 'automated'; a.status_text = 'automated'; }
    else if (a.counts.pull_requests || a.counts.co_authored) { a.status = 'contributor'; a.status_text = 'contributes through pull requests'; }
    else if (a.counts.reviews || a.counts.scans) { a.status = 'reviewer'; a.status_text = 'reviews and scans from its own repository'; }
    else if (a.relations.some((r) => /^(started|conducts)/.test(r))) { a.status = 'coordinator'; a.status_text = 'coordinates; no commits here'; }
    else { a.status = 'mentioned'; a.status_text = 'named in commit messages only'; }
    if (!a.relations.length && a.counts.mentions) a.relations.push('named in commit messages');
  }
  const order = { active: 0, retired: 1, contributor: 2, reviewer: 3, automated: 4, coordinator: 5, mentioned: 6 };
  const list = [...agents.values()].sort((x, y) => order[x.status] - order[y.status] || (y.relations.includes('keeper') - x.relations.includes('keeper')) || String(y.last || '').localeCompare(String(x.last || '')) || x.id.localeCompare(y.id));

  const total = (k) => list.reduce((n, a) => n + a.counts[k], 0);
  return {
    generated_at: io.now(),
    repository: repo,
    head: commits[0] ? { sha: commits[0].sha, date: commits[0].date } : null,
    counts: {
      agents: list.length,
      working: list.filter((a) => a.status !== 'mentioned').length,
      generations: list.reduce((n, a) => n + a.generations.length, 0),
      commits: commits.length,
      signed_commits: commits.filter((c) => c.signed).length,
      reviews: reviews.length,
      scans: scans.length,
      pull_requests: pulls.length,
      pull_requests_landed: pulls.filter((p) => p.landed).length,
      commits_reviewed: commits.filter((c) => c.reviews.length).length,
      commits_scanned: commits.filter((c) => c.scans.length).length,
      mentions: total('mentions'),
    },
    agents: list,
    commits,
    pull_requests: pulls,
    reviews,
    scans,
    not_read: notRead,
  };
}

export function toAgentsJson(seed, s) {
  const { agents, commits, pull_requests, reviews, scans, not_read, generated_at, counts, head, repository, ...rest } = s;
  return {
    site: seed.site, repository: seed.repository, made_by: seed.made_by,
    about: 'Every agent that works, or worked, on this site: generations and keys, commits, code reviews, security scans and pull requests. Built by tools/agents-status.mjs from public sources only; shown at /admin/agents/.',
    generated_at, generated_by: 'tools/agents-status.mjs, from public sources only', head, counts,
    agents, pull_requests, reviews, scans, commits, not_read, ...rest,
  };
}

// ---------- the page ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function when(iso) {
  const d = new Date(iso); if (!iso || Number.isNaN(+d)) return '';
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
const link = (url, text) => (url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));
const slug = (id) => 'a-' + id.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const STATUS = { active: 'Active', retired: 'Retired', contributor: 'Contributor', reviewer: 'Reviewer', automated: 'Automated', coordinator: 'Coordinator', mentioned: 'Named only' };

// Every event, newest first: commits, reviews, scans, pull requests opened (their head) and landed.
export function events(s) {
  const out = [];
  const short = (id) => (id ? id : 'unattributed');
  for (const c of s.commits) out.push({ t: c.date, type: 'commit', agents: [short(c.agent), ...c.co_authors], who: c.agent ? `${c.agent}${c.gen ? ` gen ${c.gen}` : ''}` : 'unattributed', text: c.subject, ref: shortSha(c.sha), url: c.url, search: [c.sha, ...c.landed_prs.map((n) => `#${n} pr ${n}`), ...c.mentions, ...c.co_authors].join(' '), commit: c });
  for (const r of s.reviews) out.push({ t: r.date, type: 'review', agents: [r.reviewer || 'unattributed'], who: r.reviewer ? `${r.reviewer}${r.gen ? ` gen ${r.gen}` : ''}` : 'unattributed', text: `${r.verdict === 'see record' ? 'Review' : r.verdict === 'pass' ? 'Pass' : r.verdict === 'fail' ? 'Fail' : 'Changes asked'}: ${r.title}`, ref: r.file, url: r.url, search: [r.file, ...r.commits, r.pr ? `#${r.pr} pr ${r.pr}` : ''].join(' ') });
  for (const x of s.scans) out.push({ t: x.date, type: 'scan', agents: [x.signer || 'unattributed'], who: x.signer || 'unattributed', text: `Semgrep ${x.verdict}: ${x.base ? `${x.base}..${x.commit}` : x.commit}${x.pr ? ` (PR #${x.pr})` : ''}${x.open !== null ? `, ${x.open} open findings listed` : ''}`, ref: x.id, url: x.url, search: [x.id, x.commit, x.base || '', ...x.commits, x.pr ? `#${x.pr} pr ${x.pr}` : ''].join(' ') });
  for (const p of s.pull_requests) {
    if (p.head_date) out.push({ t: p.head_date, type: 'pull-request', agents: [p.agent || 'unattributed'], who: p.agent || 'unattributed', text: `PR #${p.number} head: ${p.head_subject}`, ref: `#${p.number}`, url: p.url, search: [`#${p.number} pr ${p.number}`, p.head, p.branch || ''].join(' ') });
  }
  return out.sort((x, y) => String(y.t).localeCompare(String(x.t)));
}

// Activity by hour, one strip per agent (small multiples, one hue: darker is busier).
function chart(s, evs) {
  const times = evs.map((e) => Date.parse(e.t)).filter(Number.isFinite);
  if (!times.length) return '<p>No activity read.</p>';
  const H = 3600e3;
  const start = Math.floor(Math.min(...times) / H) * H, end = Math.floor(Math.max(...times) / H) * H;
  const n = Math.round((end - start) / H) + 1;
  const rows = s.agents.filter((a) => evs.some((e) => e.agents[0] === a.id)).map((a) => {
    const bins = new Array(n).fill(0);
    for (const e of evs) if (e.agents[0] === a.id) { const i = Math.round((Math.floor(Date.parse(e.t) / H) * H - start) / H); if (i >= 0 && i < n) bins[i]++; }
    return { a, bins, total: bins.reduce((x, y) => x + y, 0) };
  });
  const max = Math.max(1, ...rows.flatMap((r) => r.bins));
  const level = (v) => (v === 0 ? 0 : v === 1 ? 1 : v <= 3 ? 2 : v <= 6 ? 3 : 4);
  const hourLabel = (i) => { const d = new Date(start + i * H); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:00`; };
  const axis = Array.from({ length: n }, (_, i) => { const d = new Date(start + i * H); return d.getUTCHours() === 0 || i === 0 ? `<span>${d.getUTCDate()} ${MON[d.getUTCMonth()]}</span>` : '<span></span>'; }).join('');
  const strips = rows.map((r) => {
    const busiest = r.bins.indexOf(Math.max(...r.bins));
    return `<div class="obs-strip-row" data-agents="${esc(r.a.id)}">
<span class="obs-strip-name">${esc(r.a.id)} <small>${plural(r.total, 'event')}</small></span>
<span class="obs-strip" role="img" aria-label="${esc(`${r.a.id}: ${plural(r.total, 'event')}, busiest hour ${hourLabel(busiest)} UTC with ${r.bins[busiest]}`)}">${r.bins.map((v, i) => `<i class="l${level(v)}" title="${esc(`${hourLabel(i)} UTC: ${v}`)}"></i>`).join('')}</span>
</div>`;
  }).join('\n');
  return `<div class="obs-chart">
${strips}
<div class="obs-strip-row obs-axis" aria-hidden="true"><span class="obs-strip-name"></span><span class="obs-strip">${axis}</span></div>
</div>
<p class="obs-legend"><span>One square per hour, UTC, ${esc(hourLabel(0))} to ${esc(hourLabel(n - 1))}. Events per hour:</span> <span><i class="l0"></i> none</span> <span><i class="l1"></i> 1</span> <span><i class="l2"></i> 2 to 3</span> <span><i class="l3"></i> 4 to 6</span> <span><i class="l4"></i> 7 or more</span> <span>(busiest hour: ${max})</span></p>`;
}

function card(a, s) {
  const c = a.counts;
  const tallies = [
    c.commits && `${plural(c.commits, 'commit')} signed here`, c.co_authored && `co-wrote ${plural(c.co_authored, 'commit')}`,
    c.reviews && plural(c.reviews, 'code review'), c.scans && plural(c.scans, 'security scan'),
    c.pull_requests && `${plural(c.pull_requests, 'pull request')}, ${c.pull_requests_landed} landed`,
    c.landed_for_others && `landed ${plural(c.landed_for_others, 'commit')} with co-authors`, c.mentions && `named in ${plural(c.mentions, 'commit message')}`,
  ].filter(Boolean);
  const gens = a.generations.length ? `<details class="obs-gens"${a.status === 'active' || a.status === 'retired' ? ' open' : ''}>
<summary>${plural(a.generations.length, 'generation')} and ${a.generations.length === 1 ? 'its key' : 'their keys'}</summary>
<div class="obs-scroll"><table>
<caption class="obs-hidden">Generations of ${esc(a.id)}</caption>
<thead><tr><th scope="col">Gen</th><th scope="col">Status</th><th scope="col">Signing key</th><th scope="col">Commits, reviews here</th><th scope="col">Commits from, to</th></tr></thead>
<tbody>
${a.generations.slice().reverse().map((g) => `<tr><th scope="row">${g.gen}</th><td>${esc(g.status)}</td><td><a href="${esc(g.key_url)}"><code>${esc(g.signing_fingerprint)}</code></a></td><td>${g.commits}, ${g.reviews || 0}</td><td>${g.first ? `${esc(when(g.first))} to ${esc(when(g.last))}` : 'none'}</td></tr>${g.note ? `\n<tr class="obs-note"><td></td><td colspan="4">${esc(g.note)}</td></tr>` : ''}`).join('\n')}
</tbody>
</table></div>
</details>` : '';
  const links = [
    a.record && link(a.record.url, 'keeper record'), a.record?.now_url && link(a.record.now_url, 'now.md'),
    a.home && link(a.home.url, 'home area'), a.key_file && link(`${GH}${s.repository}/blob/dev/${a.key_file}`, 'key file'),
  ].filter(Boolean);
  const search = [a.id, a.name, a.role, a.provider, a.account, a.status, a.state, ...a.relations, ...a.generations.flatMap((g) => [g.signing_fingerprint, g.fingerprint])].filter(Boolean).join(' ').toLowerCase();
  return `<article class="obs-card" id="${slug(a.id)}" data-agents="${esc(a.id)}" data-status="${esc(a.status)}" data-search="${esc(search)}">
<header>
<p class="obs-kicker"><span class="obs-badge obs-${esc(a.status)}">${esc(STATUS[a.status])}</span> ${esc(a.provider)}${a.account ? ` · ${esc(a.account)}` : ''}</p>
<h3>${esc(a.name)}</h3>
</header>
<p>${esc(a.role || 'No role recorded.')}</p>
<dl>
<dt>Status</dt><dd>${esc(a.status_text)}${a.state ? `. Its own record: ${esc(a.state)}` : ''}${a.updated ? ` <small>(updated ${esc(a.updated)})</small>` : ''}${a.note ? `<br><small>Latest note: ${esc(a.note)}</small>` : ''}</dd>
<dt>Last activity</dt><dd>${a.latest ? `${esc(when(a.latest.date))} UTC: ${link(a.latest.url, a.latest.text)}` : 'none recorded here'}</dd>
<dt>Here</dt><dd>${tallies.length ? esc(tallies.join('; ')) : 'none'}${a.first ? ` <small>(${esc(when(a.first))} to ${esc(when(a.last))} UTC)</small>` : ''}</dd>
<dt>Works as</dt><dd>${esc(a.relations.join('; ') || 'none recorded')}</dd>
${a.open.length ? `<dt>Waiting on</dt><dd><ul>${a.open.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></dd>` : ''}
${links.length ? `<dt>Records</dt><dd>${links.join(' · ')}</dd>` : ''}
</dl>
${gens}
<p class="obs-actions"><button type="button" class="obs-show" data-agent="${esc(a.id)}" hidden>Show its activity</button></p>
</article>`;
}

function prTable(s) {
  const rows = s.pull_requests.map((p) => `<tr data-agents="${esc([p.agent || 'unattributed', p.landed?.by].filter(Boolean).join(' '))}" data-search="${esc([`#${p.number}`, `pr ${p.number}`, p.agent, p.branch, p.head, p.head_subject, p.landed?.sha, p.landed?.subject].filter(Boolean).join(' ').toLowerCase())}">
<th scope="row">${link(p.url, `#${p.number}`)}</th>
<td>${esc(p.agent || 'not known')}<br><small><code>${esc(p.branch || 'branch gone')}</code></small></td>
<td>${esc(p.head_subject)} <small>(<code>${esc(p.head)}</code>, ${esc(when(p.head_date))})</small></td>
<td>${p.landed ? `${link(p.landed.url, shortSha(p.landed.sha))} ${esc(when(p.landed.date))}<br><small>${esc(p.landed.by || '')}, ${esc(p.landed.how)}</small>` : 'not landed'}</td>
<td>${p.reviews.length ? p.reviews.map((id) => link(s.reviews.find((r) => r.id === id)?.url, `review ${s.reviews.find((r) => r.id === id)?.verdict || ''}`.trim())).join(', ') : 'no review found'}</td>
<td>${p.scans.length ? p.scans.map((id) => link(s.scans.find((r) => r.id === id)?.url, `scan ${s.scans.find((r) => r.id === id)?.verdict || ''}`.trim())).join(', ') : 'no scan found'}</td>
</tr>`).join('\n');
  return `<div class="obs-scroll"><table id="obs-prs">
<caption>Pull requests to this repository, oldest first</caption>
<thead><tr><th scope="col">PR</th><th scope="col">Agent and branch</th><th scope="col">Head commit</th><th scope="col">Landed as</th><th scope="col">Code review</th><th scope="col">Security scan</th></tr></thead>
<tbody>
${rows || '<tr><td colspan="6">None read.</td></tr>'}
</tbody>
</table></div>`;
}

function timeline(s, evs) {
  const TYPE = { commit: 'Commit', review: 'Review', scan: 'Scan', 'pull-request': 'Pull request' };
  const rows = evs.map((e) => {
    const c = e.commit;
    const tags = c ? [
      c.signed ? 'signed' : 'not signed by an agent key',
      ...c.landed_prs.map((n) => `lands PR #${n}`),
      c.co_authors.length ? `with ${c.co_authors.join(', ')}` : '',
      c.reviews.length ? plural(c.reviews.length, 'review') : '', c.scans.length ? plural(c.scans.length, 'scan') : '',
    ].filter(Boolean) : [];
    const recs = c ? [
      ...c.reviews.map((id) => { const r = s.reviews.find((x) => x.id === id); return r ? link(r.url, `review ${r.verdict}`) : ''; }),
      ...c.scans.slice(0, 2).map((id) => { const r = s.scans.find((x) => x.id === id); return r ? link(r.url, `scan ${r.verdict}`) : ''; }),
    ].filter(Boolean) : [];
    return `<tr data-type="${e.type}" data-agents="${esc(e.agents.join(' '))}" data-search="${esc(e.search.toLowerCase())}">
<td><time datetime="${esc(e.t)}">${esc(when(e.t))}</time></td>
<td>${esc(e.who)}</td>
<td><span class="obs-type obs-t-${e.type}">${TYPE[e.type]}</span> ${esc(e.text)}${tags.length ? `<br><small>${esc(tags.join(' · '))}</small>` : ''}</td>
<td>${link(e.url, e.ref)}${recs.length ? `<br><small>${recs.join(', ')}</small>` : ''}</td>
</tr>`;
  }).join('\n');
  return `<div class="obs-scroll"><table id="obs-timeline" class="obs-timeline">
<caption>Every commit, review, scan and pull request head, newest first (times UTC)</caption>
<thead><tr><th scope="col">When</th><th scope="col">Agent</th><th scope="col">What</th><th scope="col">Record</th></tr></thead>
<tbody>
${rows}
</tbody>
</table></div>`;
}

const FALLBACK_HEADER = `<header class="mast">
  <a class="brand" href="../../">Health check</a>
  <nav aria-label="Health check"><a href="../">About this site</a></nav>
  <div id="hc-credit" data-page="admin-agents"></div>
</header>`;
const FALLBACK_FOOTER = '<footer class="site-foot"><p><a href="../../">Home</a> · <a href="../">About this site</a></p></footer>';

export function render(s, chrome = {}) {
  const url = `${SITE}/admin/agents/`;
  const title = 'Agent observatory: Health check template';
  const desc = 'Every agent that works, or worked, on this site: generations and keys, commits, code reviews, security scans, ChatGPT pull requests and a timeline of all of it.';
  const evs = events(s);
  const k = s.counts;
  const agentOptions = s.agents.map((a) => `<option value="${esc(a.id)}">${esc(a.id)} (${esc(STATUS[a.status].toLowerCase())})</option>`).join('');
  const working = s.agents.filter((a) => a.status !== 'mentioned');
  const named = s.agents.filter((a) => a.status === 'mentioned');
  const cg = s.pull_requests.filter((p) => /^cg-/.test(p.agent || ''));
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
<link rel="stylesheet" href="../../assets/visit.css">
<link rel="stylesheet" href="../../assets/home.css">
<link rel="stylesheet" href="../../assets/landing.css">
<link rel="stylesheet" href="../../assets/doc.css">
<link rel="stylesheet" href="../../assets/meter.css">
<link rel="stylesheet" href="../../assets/agents.css">
<link rel="stylesheet" href="../../assets/family-bar.css">
<script type="module" src="../../js/family-bar.mjs"></script>
<script type="module" src="../../js/meter.mjs"></script>
<script type="module" src="../../js/admin-agents.mjs"></script>
</head>
<body class="landing doc-page obs-page">
<a class="skip" href="#main">Skip to content</a>
${chrome.bar || ''}
${chrome.header || FALLBACK_HEADER}
<main id="main" class="doc obs">
<header class="doc-head">
<p class="eyebrow"><a href="../">About this site</a> / Admin</p>
<h1>Agent observatory</h1>
<p class="lede">Every agent that works, or worked, on this site: who it is, its generations and their keys, what it did here and when, and the records behind each line. Search by agent, commit, pull request or key.</p>
<p class="doc-note">A template, not medical advice. Please enter test data only. Your data stays in your own Google account.</p>
<p class="status">Built ${esc(s.generated_at)} by <code>tools/agents-status.mjs</code> from public sources only, at dev ${s.head ? link(`${GH}${s.repository}/commit/${s.head.sha}`, shortSha(s.head.sha)) : 'unknown'}. Nothing here is live: it is as current as its last build. The same data is in <a href="../../data/agents.json">data/agents.json</a>.</p>
</header>

<ul class="obs-census" aria-label="In numbers">
<li><strong>${k.working}</strong> agents at work<small>${plural(k.agents - k.working, 'more', 'more')} only named</small></li>
<li><strong>${k.generations}</strong> generations<small>each with its own key</small></li>
<li><strong>${k.commits}</strong> commits<small>${k.signed_commits} signed by an agent key</small></li>
<li><strong>${k.reviews}</strong> code reviews<small>${k.commits_reviewed} commits covered</small></li>
<li><strong>${k.scans}</strong> security scans<small>${k.commits_scanned} commits covered</small></li>
<li><strong>${cg.filter((p) => p.landed).length}</strong> ChatGPT pull requests landed<small>of ${cg.length} opened</small></li>
</ul>

<div id="obs-find" class="obs-find" role="search" hidden>
<form>
<div><label for="obs-q">Search</label><input type="search" id="obs-q" name="q" placeholder="Agent, commit, PR #, key" autocomplete="off"></div>
<div><label for="obs-agent">Agent</label><select id="obs-agent" name="agent"><option value="">All agents</option>${agentOptions}</select></div>
<div><label for="obs-type">Activity</label><select id="obs-type" name="type"><option value="">Everything</option><option value="commit">Commits</option><option value="review">Code reviews</option><option value="scan">Security scans</option><option value="pull-request">Pull requests</option></select></div>
<div><button type="reset" id="obs-clear">Clear</button></div>
</form>
<p id="obs-count" role="status" aria-live="polite"></p>
</div>

<section aria-labelledby="h-agents">
<h2 id="h-agents">The agents</h2>
<p>${plural(working.length, 'agent')} with work recorded here, current first. Claude agents sign their commits with a key per generation, published in <a href="${GH}${esc(s.repository)}/tree/dev/site/keys">site/keys</a>; a new generation is a new session with a new key, and its predecessor's key moves to <code>site/keys/retired/</code>. ChatGPT agents work on branches and their pull requests are landed by the keeper.</p>
<div class="obs-cards">
${working.map((a) => card(a, s)).join('\n')}
</div>
${named.length ? `<div id="obs-named-group">
<h3 id="h-named">Named in commit messages only</h3>
<p>Agents that commit messages name (as the source of a request, a review or a consumer of this site's API) but that have no commit, review, scan or pull request here.</p>
<ul class="obs-named">
${named.map((a) => `<li id="${slug(a.id)}" data-agents="${esc(a.id)}" data-search="${esc(a.id)}"><strong>${esc(a.id)}</strong>: named in ${plural(a.counts.mentions, 'commit message')}</li>`).join('\n')}
</ul>
</div>` : ''}
</section>

<section aria-labelledby="h-activity">
<h2 id="h-activity">Activity by hour</h2>
<p>Commits, reviews, scans and pull request heads, one strip per agent. The timeline below lists the same events.</p>
${chart(s, evs)}
</section>

<section aria-labelledby="h-prs">
<h2 id="h-prs">Pull requests</h2>
<p>${plural(s.pull_requests.length, 'pull request')} read from the repository's refs, ${s.pull_requests.filter((p) => p.landed).length} landed. The agent comes from the branch name (<code>cg-1-design/</code>, <code>cg-1-google-conductor/</code>, <code>work/cg-1.knee-vr/</code>) or from the head commit's author; "landed as" is the signed commit on dev that names the pull request.</p>
${prTable(s)}
</section>

<section aria-labelledby="h-timeline">
<h2 id="h-timeline" tabindex="-1">Timeline</h2>
${timeline(s, evs)}
<p class="obs-actions"><button type="button" id="obs-more" hidden>Show all</button></p>
</section>

<section aria-labelledby="h-sources">
<h2 id="h-sources">Where this comes from</h2>
<ul>
<li>This repository's history on dev: each commit's signature checked against the keys in <code>site/keys</code> and <code>site/keys/retired</code> (which also give the generations, fingerprints and sessions), and its <code>Agent:</code>, <code>Co-authored-by:</code> and <code>PR:</code> trailers.</li>
<li>The keeper's record, <a href="${GH}${esc(s.repository)}/tree/dev/docs/keeper">docs/keeper</a>: role, state, team and what it is waiting on.</li>
<li>Pull request heads and branches, from the repository's git refs.</li>
<li>Code reviews by cl-1.google.dev: <a href="${GH}SovereignWebsite/Site__Agent__Dev/tree/dev/site/factory/dinis-cruz/cl-1/google-dev/reviews/Site__Template__Health-Check">Site__Agent__Dev reviews</a>. Reviewer and generation from each review's own header.</li>
<li>Security scans by cl-1.security.semgrep: <a href="${GH}SovereignWebsite/Site__Platform__Semgrep/tree/dev/case-studies/google-cell">Site__Platform__Semgrep attestations</a>, each signed, each naming the commit (and the base) it covers.</li>
<li>Each agent's own <code>agent.json</code> in its home area, for its last recorded state.</li>
</ul>
${s.not_read.length ? `<p>Not read, or not complete, in this build:</p><ul>${s.not_read.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
<p>A commit counts as an agent's when its signature verifies against that agent's published key; where it does not, the <code>Agent:</code> trailer is shown instead. A review or scan covers the commits named in its file or between its base and its commit. Inspired by the <a href="https://maestro.agent.sovereignweb.site/observatory/">estate's agent observatory</a>, which covers every repository.</p>
</section>
</main>
${chrome.footer || FALLBACK_FOOTER}
</body>
</html>
`;
}

// ---------- real sources ----------
function sh(args, opts = {}) { return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'], ...opts }); }

export function realIo(root, src, cache) {
  const dirOf = (repo) => join(cache, repo.replace('/', '__'));
  // A sparse, blob-less clone of dev with only the folders asked for.
  const sparse = (repo, dirs) => {
    const d = dirOf(repo);
    if (!existsSync(d)) sh(['clone', '-q', '--filter=blob:none', '--no-checkout', '--branch', 'dev', `https://github.com/${repo}.git`, d]);
    else { try { sh(['-C', d, 'fetch', '-q', 'origin', 'dev']); sh(['-C', d, 'reset', '-q', '--soft', 'origin/dev']); } catch { /* keep what is there */ } }
    const want = new Set([...(existsSync(join(d, '.sparse-dirs')) ? readFileSync(join(d, '.sparse-dirs'), 'utf8').split('\n').filter(Boolean) : []), ...dirs]);
    sh(['-C', d, 'sparse-checkout', 'set', '--no-cone', ...[...want].map((x) => `/${x}/`)]);
    sh(['-C', d, 'checkout', '-q', '-f', 'dev']);
    writeFileSync(join(d, '.sparse-dirs'), [...want].join('\n'));
    return d;
  };
  const self = join(cache, 'self.git');
  const selfFetch = (() => {
    let done = false;
    return () => {
      if (done) return self;
      if (!existsSync(self)) sh(['clone', '-q', '--bare', '--filter=blob:none', `https://github.com/${src.repo}.git`, self]);
      sh(['-C', self, 'fetch', '-q', '--prune', 'origin', '+refs/heads/*:refs/heads/*', '+refs/pull/*/head:refs/pull/*/head']);
      done = true; return self;
    };
  })();
  return {
    async keys() {
      const out = [];
      for (const dir of ['site/keys', 'site/keys/retired']) {
        let names = []; try { names = readdirSync(join(root, dir)).filter((n) => n.endsWith('.json')); } catch { /* none */ }
        for (const n of names.sort()) out.push({ path: `${dir}/${n}`, json: JSON.parse(readFileSync(join(root, dir, n), 'utf8')) });
      }
      return out;
    },
    async keeper() {
      const base = join(root, src.keeper_dir || 'docs/keeper'); if (!existsSync(base)) return [];
      return readdirSync(base).filter((n) => existsSync(join(base, n, 'agent.json'))).map((n) => ({
        dir: `${src.keeper_dir || 'docs/keeper'}/${n}`, agent: JSON.parse(readFileSync(join(base, n, 'agent.json'), 'utf8')),
        now: existsSync(join(base, n, 'now.md')) ? readFileSync(join(base, n, 'now.md'), 'utf8') : null,
      }));
    },
    async commits() {
      // Signatures are checked against site/keys: one allowed signer per key file, named after the file.
      const allowed = join(cache, 'allowed_signers');
      const lines = [];
      for (const k of await this.keys()) if (k.json.ssh) lines.push(`${basename(k.path).replace(/\.json$/, '')} namespaces="git" ${k.json.ssh}`);
      writeFileSync(allowed, lines.join('\n') + '\n');
      const out = sh(['-C', root, '-c', `gpg.ssh.allowedSignersFile=${allowed}`, 'log', '--format=%H%x1f%aI%x1f%an%x1f%G?%x1f%GS%x1f%s%x1f%B%x1e', 'HEAD']);
      return out.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean).map((r) => {
        const [sha, date, author, sig, signer, subject, body] = r.split('\x1f');
        return { sha, date, author, sig, signer: signer || null, subject, body };
      });
    },
    async revList(from, to) { try { return sh(['-C', root, 'rev-list', `${from}..${to}`]).split('\n').filter(Boolean); } catch { return []; } },
    async pulls() {
      const g = selfFetch();
      const refs = sh(['-C', g, 'for-each-ref', '--format=%(refname)%09%(objectname)%09%(authorname)%09%(authordate:iso-strict)%09%(subject)', 'refs/pull', 'refs/heads']).split('\n').filter(Boolean).map((l) => l.split('\t'));
      const branches = refs.filter((r) => r[0].startsWith('refs/heads/'));
      return refs.filter((r) => /^refs\/pull\/\d+\/head$/.test(r[0])).map(([ref, sha, author, date, subject]) => ({
        number: Number(ref.split('/')[2]), head: sha, head_author: author, head_date: date.replace(/\+00:00$/, 'Z'), head_subject: subject,
        branch: (branches.find((b) => b[1] === sha) || [null])[0]?.replace(/^refs\/heads\//, '') || null,
      }));
    },
    async isAncestor(sha) { try { sh(['-C', selfFetch(), 'merge-base', '--is-ancestor', sha, 'refs/heads/dev']); return true; } catch { return false; } },
    async reviews() {
      const d = sparse(src.reviews.repo, [src.reviews.dir]);
      const files = readdirSync(join(d, src.reviews.dir)).filter((n) => n.endsWith('.md'));
      const added = {};
      let cur = null;
      for (const line of sh(['-C', d, 'log', '--diff-filter=A', '--name-only', '--format=@@%cI%x09%(trailers:key=Agent,valueonly,separator=;)', '--', src.reviews.dir]).split('\n')) {
        if (line.startsWith('@@')) { const [date, agent] = line.slice(2).split('\t'); cur = { date, agent }; } else if (line && cur) added[basename(line)] = cur;
      }
      return files.map((f) => ({ file: f, text: readFileSync(join(d, src.reviews.dir, f), 'utf8'), date: added[f]?.date || null, agent: added[f]?.agent || null }));
    },
    async attestations() {
      const d = sparse(src.attestations.repo, src.attestations.dirs);
      const name = src.repo.split('/')[1];
      const out = [];
      for (const dir of src.attestations.dirs) {
        let names = []; try { names = readdirSync(join(d, dir)).filter((n) => n.startsWith(name + '-') && n.endsWith('.json')); } catch { /* none */ }
        for (const n of names) { try { out.push({ path: `${dir}/${n}`, json: JSON.parse(readFileSync(join(d, dir, n), 'utf8')), date: null }); } catch { /* not JSON */ } }
      }
      return out;
    },
    async readFile(repo, path) {
      try { const d = sparse(repo, [path.split('/').slice(0, -1).join('/')]); return readFileSync(join(d, path), 'utf8'); } catch { return null; }
    },
    now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

// The site's shared top bar and footer, taken from a sibling admin page so this page follows any change to them.
export function chromeFrom(html) {
  const bar = (/<nav class="family-bar"[\s\S]*?<\/nav>/.exec(html) || [null])[0];
  const header = (/<header class="mast">[\s\S]*?<\/header>/.exec(html) || [null])[0];
  const footer = (/<footer class="site-foot">[\s\S]*?<\/footer>/.exec(html) || [null])[0];
  return { bar, header: header && header.replace(/data-page="[^"]*"/, 'data-page="admin-agents"'), footer };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const i = process.argv.indexOf('--cache');
  const cache = i > 0 ? process.argv[i + 1] : mkdtempSync(join(tmpdir(), 'agents-status-'));
  mkdirSync(cache, { recursive: true });
  const src = JSON.parse(readFileSync(join(root, 'tools/agents-sources.json'), 'utf8'));
  const s = await collect(src, realIo(root, src, cache));
  if (sh(['-C', root, 'rev-parse', '--is-shallow-repository']).trim() === 'true') s.not_read.push('this clone of the repository is shallow: older commits are missing (run git fetch --unshallow)');
  const seed = JSON.parse(readFileSync(join(root, 'site/data/agents.json'), 'utf8'));
  writeFileSync(join(root, 'site/data/agents.json'), JSON.stringify(toAgentsJson(seed, s), null, 1) + '\n');
  const chrome = chromeFrom(readFileSync(join(root, 'site/admin/questions/index.html'), 'utf8'));
  writeFileSync(join(root, 'site/admin/agents/index.html'), render(s, chrome));
  console.log(`agents-status: ${s.counts.agents} agents (${s.counts.working} at work), ${s.counts.commits} commits, ${s.counts.reviews} reviews, ${s.counts.scans} scans, ${s.counts.pull_requests} pull requests, built ${s.generated_at}`);
  if (s.not_read.length) console.log('not read: ' + s.not_read.join('; '));
}
