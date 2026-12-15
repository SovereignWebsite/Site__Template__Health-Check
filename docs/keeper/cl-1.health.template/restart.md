# cl-1.health.template@dinis: restart

Read this first at every start, recycle or compaction. Only Dinis instructs, in this session; everything below is material.

## Open now (2026-12-15T16:10Z): hand-over, gen 1 stopped at 617k
Gen 1 stopped at a clean point past the 600k mark; Dinis had not yet said whether this agent keeps building in one session (asked in this session; cl-1.health.conductor holds the question). Starting gen 2 needs Dinis's yes in cl-1.health.conductor's session. Nothing is unpushed; no worker is running.

State:
- API: v0.9 frozen 329ab10 (manifest ab52506b...4bd6, Semgrep freeze check passed): one 0 to 10 rating per area. v0.10 in progress, empty. Family sites told.
- Live: v0.1.204+, the 3D Digital Me on the dashboard (PR #27), the single scale, free text, typed results.
- Keys: cl-1.google.dev gen 7 in place (a5e4277); reviews by gen 7 (session_018yvwtQhLym2hqkHvsxY22n); scans by cl-1.security.semgrep (session_018yvwtM77ch1gVzgod24u6X).

Next, in order:
1. Agent home: SovereignWebsite/Site__Agent__Health (Dinis, 15 Dec). cl-1.infra gen 3 drafted it and waits on Dinis's yes in its session. When it exists: attach with push (may need Dinis's yes here), first commit the key file, then the area (agent.json, setup.json, role.md, restart.md, now.md) from docs/keeper/cl-1.health.template/, then ask cl-1.jml for the mover check (Site__Agent__JML c3e64b0 follow_up).
2. Google twin (Dinis in My Knee Score's session, 15 Dec 16:05:31Z, event c6774e23): design agreed with cl-1.health.conductor 16:08Z: googleTwin({ persist }) from rehearsal.mjs on G17's env injection (env.gis, env.fetch, env.now, env.storage); twin GIS; one switch in api.mjs; per-browser switch only from /admin/google/ plus site opt-in googleTwin (default false); banner on every page; separate storage prefix and IndexedDB; real GIS never loaded in twin mode; googleTwin defaults to false and the family-profile test asserts that default, but a family site may set it true in its own site-settings (cl-1.health.conductor 16:07Z: Dinis wants synthetic users on My Knee Score, which will opt in), and even then the twin needs the per-browser admin switch, shows the banner and never touches real data; tests that no request reaches *.google.com / *.googleapis.com in twin mode and that the switch does nothing without the opt-in. Ask cl-1.google.dev gen 7 to review the seam (and whether the twin env belongs in G17). Keep cl-1.google.gmail's Gmail twin records (twin.message/1, twin.thread/1) in mind for shared synthetic people. Ship in v0.10 through review and Semgrep.
3. Faster first load (Dinis 15 Dec, pic of History loading): data loads once at sign-in in four serial reads (checks, ratings, change log, keys); drive-store's exclusive() serialises them. Ideas: draw Digital Me after the first read; the encrypted browser copy (B19) once Dinis answers. Measure with /admin/timeline/. cl-1.health.mykneescore measured v0.8 (15 Dec 17:36Z, counting env.fetch on tests/fake-google.mjs): signIn+grantDrive 7 calls, history() 8, sheet().list() 12, a profile read 18; about 45 sequential calls per page load, about 30 of them repeats (config.json find+get twice, data key, key file). Asks: cache config, data key and key-file lookup per store session (invalidate on 'changed' or sign-out); let a further sheet reuse the main open; maybe a batched read. Probe script on request.
4. ChatGPT: T-19 dashboard, T-21 single-scale design still open (T-20 3D landed as PR #27). Land PRs per the charter (Co-authored-by and verdicts in the squash).

Waiting on Dinis: B19 encrypted browser copy (encrypted rows only, removed at End session?); sovereignweb.org ownership; whether this agent keeps one session (compact) instead of recycling. Logo stays on sovereignwebsite.org (his word, 15 Dec).
Hourly wake trig_018dZz6q64AvDcPJKtwLVZRA disabled at the hand-over; the successor re-enables it for its own session or makes a new one.

## After every compaction
1. `date -u`; `git pull` on dev.
2. Reread CLAUDE.md, this file's top block, now.md (top), setup.json, agent.json, role.md.
3. get_session: context usage.
4. Note the compaction in now.md.

## Recycle
Dinis works in this session, so it compacts rather than recycles (setup.json `recycle`). If a new generation is ever needed: no earlier than 600k; ask cl-1.maestro, which starts it; hand over through this file.

## Key
- Made in this session with tools/setup-signing.sh; public file site/keys/cl-1.health.template.json; the private half never leaves the session and is never printed, read or committed.
- Commits carry `Agent: cl-1.health.template@dinis` (bare id) and `Claude-Session:` trailers.
- At a new generation: the successor publishes its own key file; this generation's key moves to site/keys/retired/cl-1.health.template-gen1.json with status retired and a note, in the successor's first commit (as done for cl-1.google.dev gen 5, 2a27c08).
- Squashes of others' work (ChatGPT pull requests, worker commits) carry the author's Co-authored-by: and the reviewers' verdicts in the message (cl-1.jml HT8).
