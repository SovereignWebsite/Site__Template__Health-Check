// H19: the agents admin page and its data, built by tools/agents-status.mjs from public sources. No network here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collect, render, toAgentsJson, clean, stageOf } from '../tools/agents-status.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sources = JSON.parse(readFileSync(root + 'tools/agents-sources.json', 'utf8'));

// A fake of the public sources: files in agents' home repositories, the last commit of each area, the cells' PRs.
function fakeIo() {
  const files = {
    'SovereignWebsite/Site__Agent__Conductor:site/factory/dinis-cruz/cl-1/google/agent.json': JSON.stringify({
      state: '🟢 ▶️ conducting <b>H19</b>', updated: '2026-12-12T21:50Z',
      waiting_on: [{ what: 'Semgrep scan of PR 2', who: 'cl-1.security.semgrep', since: '2026-12-12T21:45Z' }, 'client ID from cl-1.gcp'],
    }),
    'SovereignWebsite/Site__Agent__GCP:site/factory/dinis-cruz/cl-1/gcp/agent.json': JSON.stringify({ state: 'serving', waiting_on: { what: 'licence reviews', who: 'cl-1.jml', since: '2026-12-11T13:09Z' } }),
    'SovereignWebsite/Site__Agent__Dev:site/factory/dinis-cruz/cl-1/google-dev/agent.json': JSON.stringify({
      state: 'reviewing; token ghp_abcdefghijklmnopqrstuvwxyz0123456789 and mail someone@example.com', updated: '2026-12-12T21:46Z', waiting_on: [],
    }),
    'SovereignWebsite/Site__Agent__Dev:site/factory/dinis-cruz/cl-1/google-dev/reviews/AgileCell__Platform__Google/pr-1-2d525d9.md': '## Verdict\n\nPass.\n\n## Re-review at a9b2bb2\n\nPass.',
    'SovereignWebsite/Site__Platform__Semgrep:case-studies/google-cell/AgileCell__Platform__Google-a9b2bb2aaaaa.json': '{}',
  };
  const lastCommit = { 'SovereignWebsite/Site__Agent__Conductor:site/factory/dinis-cruz/cl-1/google': { sha: 'b5d2c0d1234567', date: '2026-12-12T21:49:00Z', subject: 'cl-1.google.conductor: H19 brief <script>' } };
  const prs = {
    'SovereignWebsite/AgileCell__Platform__Google': [
      { number: 1, title: 'Show all 22 cards', state: 'open', merged_at: null, head_sha: 'a9b2bb2aaaaaaaaa', head_ref: 'cg/board', author: 'someone', html_url: 'https://github.com/SovereignWebsite/AgileCell__Platform__Google/pull/1', updated_at: '2026-12-12T21:44:00Z' },
      { number: 2, title: 'Landed one', state: 'closed', merged_at: '2026-12-12T21:00:00Z', head_sha: 'ccccccc', head_ref: 'x', html_url: 'https://github.com/SovereignWebsite/AgileCell__Platform__Google/pull/2', updated_at: '2026-12-12T21:00:00Z' },
    ],
  };
  return {
    readFile: async (repo, path) => files[`${repo}:${path}`] ?? null,
    listDir: async (repo, dir) => Object.keys(files).filter((k) => k.startsWith(`${repo}:${dir}/`)).map((k) => k.slice(repo.length + dir.length + 2)).filter((n) => !n.includes('/')),
    lastCommit: async (repo, path) => lastCommit[`${repo}:${path}`] ?? null,
    pulls: async (repo) => prs[repo] ?? [],
    now: () => '2026-12-12T22:00:00Z',
  };
}

test('sources list every agent of the brief, each with a role', () => {
  const names = sources.agents.map((a) => a.agent);
  for (const n of ['cl-1.google.conductor@dinis', 'cl-1.google.dev@dinis', 'cl-1.google.tools@dinis', 'cl-1.security.semgrep@dinis', 'cl-1.appsec.threat-modeling@dinis', 'cl-1.gcp@dinis', 'cl-1.infra@dinis', 'cg-1.google.conductor@dinis']) assert.ok(names.includes(n), n);
  for (const a of sources.agents) assert.ok(a.role && a.role.length > 3, a.agent);
});

test('collect reads state, open items and last commit, and survives a missing agent.json', async () => {
  const s = await collect(sources, fakeIo());
  const c = s.agents.find((a) => a.agent === 'cl-1.google.conductor@dinis');
  assert.equal(c.updated, '2026-12-12T21:50Z');
  assert.deepEqual(c.open, ['Semgrep scan of PR 2 (cl-1.security.semgrep, since 2026-12-12T21:45Z)', 'client ID from cl-1.gcp']);
  assert.equal(c.last_commit.url, 'https://github.com/SovereignWebsite/Site__Agent__Conductor/commit/b5d2c0d1234567');
  const gcp = s.agents.find((a) => a.agent === 'cl-1.gcp@dinis');
  assert.deepEqual(gcp.open, ['licence reviews (cl-1.jml, since 2026-12-11T13:09Z)'], 'a single object is one item, not raw JSON');
  const appsec = s.agents.find((a) => a.agent === 'cl-1.appsec.threat-modeling@dinis');
  assert.equal(appsec.state, 'no public status file read');
  const twin = s.agents.find((a) => a.agent === 'cg-1.google.conductor@dinis');
  assert.equal(twin.home, null);
  assert.equal(s.generated_at, '2026-12-12T22:00:00Z');
});

test('clean removes tokens, keys and email addresses, and bounds length', () => {
  const t = clean('a ghp_abcdefghijklmnopqrstuvwxyz0123456789 b sk-abcdefghijklmnopqrstuv c AKIAABCDEFGHIJKLMNOP d x@y.org -----BEGIN PRIVATE KEY----- e');
  for (const bad of ['ghp_', 'sk-abc', 'AKIA', 'x@y.org', 'BEGIN PRIVATE']) assert.ok(!t.includes(bad), bad);
  assert.ok(clean('z'.repeat(1000)).length <= 300);
});

test('pipeline stages: open, reviewed, attested, landed', async () => {
  const s = await collect(sources, fakeIo());
  const p1 = s.pipeline.find((p) => p.repo === 'SovereignWebsite/AgileCell__Platform__Google' && p.number === 1);
  assert.equal(p1.review, 'pass');
  assert.equal(p1.attested, true);
  assert.equal(p1.stage, 'ready to land');
  const p2 = s.pipeline.find((p) => p.number === 2);
  assert.equal(p2.stage, 'landed');
  assert.equal(stageOf({ state: 'open', review: null, attested: false }), 'waiting for review');
  assert.equal(stageOf({ state: 'open', review: 'pass', attested: false }), 'waiting for security scan');
  assert.equal(stageOf({ state: 'open', review: 'changes', attested: false }), 'changes asked');
  assert.equal(stageOf({ state: 'closed', merged: false }), 'closed without landing');
  assert.equal(stageOf({ state: 'closed', merged: null }), 'closed');
});

test('a source that cannot be read is reported, not fatal', async () => {
  const io = fakeIo(); io.pulls = async () => { throw new Error('GitHub answered 403'); };
  const s = await collect(sources, io);
  assert.equal(s.pipeline.length, 0);
  assert.equal(s.unread.length, sources.pull_requests.length);
  assert.ok(render(s).includes('Not read in this run'));
});

test('the rendered page is static, escaped, accessible and carries the site rules', async () => {
  const html = render(await collect(sources, fakeIo()));
  assert.deepEqual(html.match(/<script[^>]*>.*?<\/script>/gi), ['<script type="module" src="../../js/meter.mjs"></script>']);
  assert.equal((html.match(/<script/gi) || []).length,1);
  assert.ok(html.includes('&lt;b&gt;H19&lt;/b&gt;') && html.includes('&lt;script&gt;'), 'agent text is escaped');
  assert.ok(!html.includes('ghp_') && !html.includes('someone@example.com'));
  assert.ok(html.includes('A template, not medical advice. Please enter test data only. Your data stays in your own Google account.'));
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'">/);
  assert.ok(html.includes('<link rel="canonical" href="https://health-check.template.sovereignweb.site/admin/agents/">'));
  for (const tag of ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) assert.ok(html.includes(tag), tag);
  assert.match(html, /<table>\s*<caption>/);
  assert.match(html, /<th scope="col">/);
  assert.equal((html.match(/<section class="panel"/g) || []).length, sources.agents.length, 'one card per agent');
  assert.match(html, /<h3 id="cl-1-google-dev-dinis">/);
  assert.ok(!/style\s*=/.test(html) && !html.includes('unsafe-inline') && !html.includes(String.fromCharCode(0x2014)));
  assert.ok(html.includes('2026-12-12T22:00:00Z'), 'shows when it was built');
});

test('agents.json keeps the seed fields and adds the status', async () => {
  const seed = JSON.parse(readFileSync(root + 'site/data/agents.json', 'utf8'));
  const out = toAgentsJson(seed, await collect(sources, fakeIo()));
  for (const k of ['site', 'repository', 'made_by', 'about']) assert.equal(out[k], seed[k], k);
  assert.ok(Array.isArray(out.agents) && out.agents.length === sources.agents.length);
  assert.ok(out.agents.every((a) => a.name && a.role), 'seed shape: name and role');
  assert.ok(Array.isArray(out.pipeline) && out.generated_at);
  assert.ok(!JSON.stringify(out).includes('ghp_'));
});

test('the committed page and data are the tool output (no hand edits)', () => {
  const html = readFileSync(root + 'site/admin/agents/index.html', 'utf8');
  const data = JSON.parse(readFileSync(root + 'site/data/agents.json', 'utf8'));
  assert.ok(html.includes(`<p class="status">Built ${data.generated_at}`), 'page and data come from the same run');
});
