// The agent observatory (/admin/agents/) and its data, built by tools/agents-status.mjs from public sources. No network here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collect, render, toAgentsJson, clean, trailers, landedPrs, mentions, reviewInfo, events, chromeFrom } from '../tools/agents-status.mjs';
import { matches } from '../site/js/admin-agents.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sources = JSON.parse(readFileSync(root + 'tools/agents-sources.json', 'utf8'));
const REPO = 'SovereignWebsite/Site__Template__Health-Check';
const sha = (c) => c.repeat(40);

// A fake of the public sources: key files, the keeper record, dev's history, pull request refs, reviews and attestations.
function fakeIo() {
  const key = (agent, session, status, fp, extra = {}) => ({ agent, session: `https://claude.ai/code/session_${session}`, status, fingerprint: 'sha256:' + fp, signing_fingerprint: 'sha256:s' + fp, ssh: 'ecdsa-sha2-nistp256 AAAA', ...extra });
  const commits = [
    { sha: sha('e'), date: '2026-12-14T01:33:02+00:00', author: 'Claude', sig: 'G', signer: 'cl-1.health.template', subject: 'Open on Digital Me (ChatGPT cg-1.design, PR #20)', body: 'Open on Digital Me\n\nNames cl-1.health.site and cl-1.google.dev-gen1.json.\n\nPR: https://github.com/SovereignWebsite/Site__Template__Health-Check/pull/20\nCo-authored-by: cg-1.design <cg-1.design@users.noreply.github.com>\nAgent: cl-1.health.template@dinis\nClaude-Session: https://claude.ai/code/session_K\n' },
    { sha: sha('d'), date: '2026-12-13T10:55:53+00:00', author: 'Claude', sig: 'G', signer: 'cl-1.google.conductor-gen2', subject: 'Shortcuts <script> (PR #12, includes #11)', body: 'Shortcuts\n\nAgent: cl-1.google.conductor@dinis\nCo-authored-by: Dinis Cruz <someone@example.com>\n' },
    { sha: sha('c'), date: '2026-12-13T00:15:00+00:00', author: 'Claude', sig: 'G', signer: 'cl-1.google.conductor-gen1', subject: "Sharing copy (ChatGPT's review on PR #14)", body: 'x\n\nAgent: cl-1.google.conductor@dinis\n' },
    { sha: sha('b'), date: '2026-12-12T22:00:00+00:00', author: 'Claude', sig: 'N', signer: null, subject: 'Unsigned work', body: 'y\n\nAgent: cl-1.google.dev@dinis\n' },
    { sha: sha('a'), date: '2026-12-11T21:09:22+00:00', author: 'agenticcells-site-factory[bot]', sig: 'E', signer: null, subject: 'Initial commit', body: 'Initial commit\n' },
  ];
  return {
    keys: async () => [
      { path: 'site/keys/cl-1.google.conductor.json', json: key('cl-1.google.conductor@dinis', 'C3', 'active', 'c3') },
      { path: 'site/keys/cl-1.health.template.json', json: key('cl-1.health.template@dinis', 'K', 'active', 'k1') },
      { path: 'site/keys/retired/cl-1.google.conductor-gen1.json', json: key('cl-1.google.conductor@dinis', 'C1', 'retired', 'c1', { retired: '2026-12-12T22:58Z: gen 1 recycled. Token ghp_abcdefghijklmnopqrstuvwxyz0123456789' }) },
      { path: 'site/keys/retired/cl-1.google.conductor-gen2.json', json: key('cl-1.google.conductor@dinis', 'C2', 'retired', 'c2', { retired: 'gen 2 handed over, started by cl-1.maestro; mail a@b.org' }) },
    ],
    keeper: async () => [{
      dir: 'docs/keeper/cl-1.health.template',
      agent: { agent: 'cl-1.health.template@dinis', project: 'Keeper of the template', started: '2026-12-13T18:25Z', state: 'keeper; hourly wake trig_018dZz6q64AvDcPJKtwLVZRA on', conductor: 'cl-1.health.conductor@dinis (https://claude.ai/code/session_X)', started_by: { agent: 'cl-1.maestro@dinis' }, waiting_on: [{ what: 'product calls', who: 'Dinis', since: '2026-12-13T18:37Z' }], team: [{ agent: 'cg-1.knee-vr (ChatGPT)', role: 'branches work/cg-1.knee-vr/*' }] },
      now: '# now\n\n## 2026-12-14T01:45Z\n- ChatGPT PRs landed.\n',
    }],
    commits: async () => commits,
    revList: async (from, to) => (from === 'aaaaaaa' && to.startsWith('ddddddd') ? [sha('d'), sha('c'), sha('b')] : []),
    pulls: async () => [
      { number: 20, head: sha('9'), head_author: 'Dinis Cruz', head_date: '2026-12-14T00:29:41+00:00', head_subject: 'Open on Digital Me', branch: 'cg-1-design/digital-me-workspace' },
      { number: 9, head: sha('8'), head_author: 'Dinis Cruz', head_date: '2026-12-13T00:04:05+00:00', head_subject: 'Add Digital Me', branch: 'work/cg-1.knee-vr/digital-me-viewer' },
      { number: 2, head: sha('b'), head_author: 'cl-1.google.dev@dinis', head_date: '2026-12-12T22:24:14+00:00', head_subject: 'gen 2 key', branch: null },
      { number: 3, head: sha('7'), head_author: 'Dinis Cruz', head_date: '2026-12-12T22:39:35+00:00', head_subject: 'Not landed', branch: 'cg-1-google-conductor/x' },
    ],
    isAncestor: async (s) => s === sha('b'),
    reviews: async () => [
      { file: 'pr-20-eeeeeee.md', text: '# Review: PR #20\n\nReviewer: cl-1.google.dev@dinis gen 5, 2026-12-14.\n\n**Verdict: pass.**', date: '2026-12-14T01:40:00+00:00', agent: 'cl-1.google.dev@dinis' },
      { file: 'range-aaaaaaa..ddddddd.md', text: '# Site__Template__Health-Check aaaaaaa..ddddddd: pass with findings\n\nReviewed 2026-12-13T12:00Z by cl-1.google.dev gen 3 for the keeper.', date: '2026-12-13T12:00:00+00:00', agent: 'cl-1.google.dev@dinis' },
      { file: 'pr-3-7777777.md', text: '# Review after landing\n\nLanded by cl-1.google.conductor gen 2. Reviewer: cl-1.google.dev@dinis gen 2.\n\n## Verdict\n\nChanges asked.', date: '2026-12-12T23:00:00+00:00', agent: 'cl-1.google.dev@dinis' },
    ],
    attestations: async () => [
      { path: 'case-studies/google-cell/pull-requests/Site__Template__Health-Check-range-aaaaaaa-ddddddd.json', json: { repository: REPO, commit: sha('d'), base: { commit: 'aaaaaaa' }, scanned_at: '2026-12-13T12:30:00Z', verdict: 'pass', signer: 'cl-1.security.semgrep@dinis', counts: { open: 3 } } },
      { path: 'case-studies/google-cell/pull-requests/Other-PR1-1234567.json', json: { repository: 'SovereignWebsite/Other', commit: sha('1'), verdict: 'pass', signer: 'cl-1.security.semgrep@dinis' } },
    ],
    readFile: async (repo, path) => (path.endsWith('google-dev/agent.json') ? JSON.stringify({ state: 'reviewing <b>HC52</b>', updated: '2026-12-14T01:00Z' }) : null),
    now: () => '2026-12-14T02:00:00Z',
  };
}

test('trailers, landed pull requests and mentions are read from commit messages', () => {
  const t = trailers('x\n\nPR: https://github.com/a/b/pull/7\nCo-authored-by: cg-1.design <x@y>\nAgent: cl-1.health.template@dinis\n');
  assert.deepEqual(t, { agent: ['cl-1.health.template@dinis'], coauthors: ['cg-1.design'], pr: [7] });
  assert.deepEqual(landedPrs('Shortcuts (PR #12, includes #11)', { pr: [] }), [11, 12]);
  assert.deepEqual(landedPrs('Copy (ChatGPT cg-1.design, PR #15)', { pr: [] }), [15]);
  assert.deepEqual(landedPrs("Sharing copy (ChatGPT's T-8 review on PR #14)", { pr: [] }), [], 'a review of a PR does not land it');
  assert.deepEqual(mentions('asked cl-1.maestro. Key cl-1.google.dev-gen1.json and cl-1.google.dev.json\nAgent: cl-1.x@dinis'), ['cl-1.maestro']);
});

test('review records give reviewer, generation and verdict', () => {
  assert.deepEqual(reviewInfo('left-right-2da6c1a.md', '# Review: x\n\nReviewer: cl-1.google.dev@dinis gen 4, 2026.\n\n**Verdict: pass.**'), { reviewer: 'cl-1.google.dev@dinis', gen: 4, title: 'x', verdict: 'pass', pr: null, range: null, shas: ['2da6c1a'] });
  const r = reviewInfo('48b87d3.md', '# Site 2da6c1a..48b87d3: pass with findings\n\nReviewed 2026-12-14T00:42Z by cl-1.google.dev gen 5 for cl-1.health.template.');
  assert.equal(r.reviewer, 'cl-1.google.dev'); assert.equal(r.gen, 5); assert.equal(r.verdict, 'pass'); assert.deepEqual(r.range, ['2da6c1a', '48b87d3']);
  const p = reviewInfo('pr-5-9df33bf.md', '# Review after landing\n\nkeeper-reviewed and landed by cl-1.google.conductor gen 2. Reviewer: cl-1.google.dev@dinis gen 2.\n\nNo findings.');
  assert.equal(p.reviewer, 'cl-1.google.dev@dinis', 'the Reviewer: line wins over who landed it'); assert.equal(p.verdict, 'pass'); assert.equal(p.pr, 5);
});

test('collect: every agent from keys, keeper record, commits, pull requests, reviews and scans', async () => {
  const s = await collect(sources, fakeIo());
  const by = (id) => s.agents.find((a) => a.id === id);
  const cond = by('cl-1.google.conductor');
  assert.deepEqual(cond.generations.map((g) => [g.gen, g.status, g.commits]), [[1, 'retired', 1], [2, 'retired', 1], [3, 'active', 0]], 'active key is the generation after the last retired one');
  assert.equal(cond.status, 'active'); assert.equal(cond.name, 'cl-1.google.conductor@dinis');
  assert.equal(cond.generations[0].key_url, `https://github.com/${REPO}/blob/dev/site/keys/retired/cl-1.google.conductor-gen1.json`);
  assert.equal(cond.counts.commits, 2, 'commits counted by verified signature');
  const keeper = by('cl-1.health.template');
  assert.ok(keeper.relations.includes('keeper'));
  assert.equal(keeper.updated, '2026-12-14T01:45Z');
  assert.deepEqual(keeper.open, ['product calls (Dinis, since 2026-12-13T18:37Z)']);
  assert.ok(!keeper.state.includes('trig_'), 'no scheduled task id on the page');
  assert.equal(keeper.counts.landed_for_others, 1);
  assert.equal(by('cl-1.google.dev').counts.commits, 1, 'an unsigned commit falls back to its Agent: trailer');
  assert.equal(s.commits.find((c) => c.sha === sha('b')).attributed_by, 'trailer');
  assert.equal(by('cl-1.google.dev').counts.reviews, 3);
  assert.equal(by('cl-1.google.dev').state, 'reviewing <b>HC52</b>', 'its own agent.json, escaped later');
  assert.equal(by('agenticcells-site-factory[bot]').status, 'automated');
  const design = by('cg-1.design');
  assert.equal(design.provider, 'ChatGPT'); assert.equal(design.counts.co_authored, 1); assert.equal(design.counts.pull_requests_landed, 1);
  assert.equal(by('cg-1.knee-vr').counts.pull_requests, 1, 'agent from the branch name');
  assert.equal(by('cl-1.security.semgrep').counts.scans, 1, 'only attestations for this repository');
  assert.equal(by('cl-1.maestro').status, 'coordinator');
  assert.ok(by('cl-1.maestro').relations.includes('started a generation'));
  assert.equal(by('cl-1.health.site').status, 'mentioned');
  assert.ok(!s.agents.some((a) => /Dinis/.test(a.id)), 'people are not agents');
  assert.ok(!s.agents.some((a) => a.id.endsWith('.json')), 'key file names are not agents');
  assert.deepEqual(s.agents[0].status, 'active');
  assert.equal(s.generated_at, '2026-12-14T02:00:00Z');
});

test('pull requests: landed by a signed commit or by their head on dev; reviews and scans attached', async () => {
  const s = await collect(sources, fakeIo());
  const pr = (n) => s.pull_requests.find((p) => p.number === n);
  assert.equal(pr(20).landed.sha, sha('e')); assert.equal(pr(20).landed.by, 'cl-1.health.template'); assert.equal(pr(20).agent, 'cg-1.design');
  assert.deepEqual(pr(20).reviews, ['pr-20-eeeeeee']);
  assert.equal(pr(2).landed.how, 'its head is on dev'); assert.equal(pr(2).agent, 'cl-1.google.dev');
  assert.equal(pr(3).landed, null); assert.equal(pr(3).agent, 'cg-1.google.conductor');
  assert.ok(s.not_read.some((x) => x.includes('#1') && x.includes('#19')), 'missing pull request numbers are reported');
  const ranged = s.commits.find((c) => c.sha === sha('c'));
  assert.deepEqual(ranged.reviews, ['range-aaaaaaa..ddddddd']); assert.equal(ranged.scans.length, 1, 'a scan covers base..commit');
  assert.equal(s.commits.find((c) => c.sha === sha('e')).reviews.length, 1, 'a PR review counts for its landing commit');
});

test('clean removes tokens, keys, scheduled task ids, email addresses and em dashes, and bounds length', () => {
  const t = clean('a ghp_abcdefghijklmnopqrstuvwxyz0123456789 b sk-abcdefghijklmnopqrstuv c AKIAABCDEFGHIJKLMNOP d x@y.org -----BEGIN PRIVATE KEY----- e');
  for (const bad of ['ghp_', 'sk-abc', 'AKIA', 'x@y.org', 'BEGIN PRIVATE']) assert.ok(!t.includes(bad), bad);
  assert.ok(!clean('wake trig_018dZz6q64AvDcPJKtwLVZRA env_01ABCDEFGHJK').match(/trig_|env_/));
  assert.equal(clean('client secret ' + 'GOCSPX' + '-abcdefghijklmnopqrstuvwxyz12 end'), 'client secret [removed] end', 'review HC55-1');
  assert.ok(!clean(`a ${String.fromCharCode(0x2014)} b`).includes(String.fromCharCode(0x2014)));
  assert.ok(clean('z'.repeat(1000)).length <= 300);
});

test('the rendered page: static, escaped, accessible, searchable, and carries the site rules', async () => {
  const s = await collect(sources, fakeIo());
  const chrome = chromeFrom(readFileSync(root + 'site/admin/questions/index.html', 'utf8'));
  const html = render(s, chrome);
  assert.deepEqual(html.match(/<script\b[^>]*>/gi), ['<script type="module" src="../../js/family-bar.mjs">', '<script type="module" src="../../js/meter.mjs">', '<script type="module" src="../../js/admin-agents.mjs">']);
  assert.ok(html.includes('&lt;script&gt;') && html.includes('&lt;b&gt;HC52&lt;/b&gt;'), 'record text is escaped');
  for (const bad of ['ghp_', 'someone@example.com', 'a@b.org', 'trig_', 'Dinis Cruz &lt;']) assert.ok(!html.includes(bad), bad);
  assert.ok(html.includes('A template, not medical advice. Please enter test data only. Your data stays in your own Google account.'));
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'">`));
  assert.ok(html.includes('<link rel="canonical" href="https://health-check.template.sovereignweb.site/admin/agents/">'));
  for (const tag of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) assert.ok(html.includes(tag), tag);
  assert.ok(html.includes('id="hc-credit" data-page="admin-agents"'), 'the shared top bar, with the meter');
  assert.ok(html.includes('<footer class="site-foot">'));
  assert.equal((html.match(/<article class="obs-card"/g) || []).length, s.agents.filter((a) => a.status !== 'mentioned').length, 'one card per agent at work');
  assert.match(html, /<article class="obs-card" id="a-cl-1-google-conductor"/);
  assert.match(html, /<table id="obs-timeline" class="obs-timeline">\s*<caption>/);
  assert.match(html, /<table id="obs-prs">\s*<caption>/);
  assert.ok(html.includes(`data-search="${sha('e')}`), 'a commit row can be found by its full hash');
  assert.ok(html.includes('<label for="obs-q">') && html.includes('<label for="obs-agent">') && html.includes('role="search"'));
  assert.ok(html.includes('<code>sha256:sc1</code>'), 'each generation shows its signing key');
  assert.ok(!/\sstyle\s*=/.test(html) && !html.includes('unsafe-inline') && !html.includes(String.fromCharCode(0x2014)));
  assert.ok(html.includes('2026-12-14T02:00:00Z'), 'shows when it was built');
  assert.equal(events(s).length, s.commits.length + s.reviews.length + s.scans.length + s.pull_requests.length);
});

test('agents.json keeps the seed fields and holds the full record', async () => {
  const seed = JSON.parse(readFileSync(root + 'site/data/agents.json', 'utf8'));
  const out = toAgentsJson(seed, await collect(sources, fakeIo()));
  for (const k of ['site', 'repository', 'made_by']) assert.equal(out[k], seed[k], k);
  for (const k of ['agents', 'commits', 'pull_requests', 'reviews', 'scans', 'not_read']) assert.ok(Array.isArray(out[k]), k);
  assert.ok(out.agents.every((a) => a.id && a.name && typeof a.role === 'string' && a.counts && Array.isArray(a.generations)));
  assert.ok(out.counts.agents === out.agents.length && out.generated_at);
  assert.ok(!JSON.stringify(out).includes('ghp_'));
});

test('the page script filters by agent, type and words, including text kept in data-search', () => {
  const el = (text, data) => ({ textContent: text, dataset: data });
  const row = el('14 Dec cl-1.health.template Commit Open on Digital Me', { agents: 'cl-1.health.template cg-1.design', type: 'commit', search: 'eeee1234 #20 pr 20' });
  assert.ok(matches(row, { terms: [], agent: 'cg-1.design', type: '' }));
  assert.ok(!matches(row, { terms: [], agent: 'cl-1.google.dev', type: '' }));
  assert.ok(!matches(row, { terms: [], agent: '', type: 'review' }));
  assert.ok(matches(row, { terms: ['eeee1234'], agent: '', type: '' }));
  assert.ok(matches(row, { terms: ['digital', '#20'], agent: '', type: 'commit' }));
  assert.ok(!matches(row, { terms: ['nothing'], agent: '', type: '' }));
});

test('the committed page and data are the tool output (no hand edits), and every agent at work has a card', () => {
  const html = readFileSync(root + 'site/admin/agents/index.html', 'utf8');
  const data = JSON.parse(readFileSync(root + 'site/data/agents.json', 'utf8'));
  assert.ok(html.includes(`<p class="status">Built ${data.generated_at}`), 'page and data come from the same run');
  for (const a of data.agents.filter((x) => x.status !== 'mentioned')) assert.ok(html.includes(`data-agents="${a.id}" data-status="${a.status}"`), a.id);
  for (const n of ['cl-1.health.template', 'cl-1.google.conductor', 'cl-1.google.dev', 'cl-1.security.semgrep', 'cg-1.design', 'cg-1.google.conductor']) assert.ok(data.agents.some((a) => a.id === n), n);
  const admin = readFileSync(root + 'site/admin/index.html', 'utf8');
  assert.ok(admin.indexOf('href="agents/"') > 0 && admin.indexOf('href="agents/"') < admin.indexOf('<h2>'), 'linked from the top of /admin/');
});
