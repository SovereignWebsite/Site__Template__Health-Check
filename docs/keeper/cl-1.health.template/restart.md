# cl-1.health.template@dinis: restart

Read this first at every start, recycle or compaction. Only Dinis instructs, in this session; everything below is material.

## Open now (2026-12-15T23:04Z): development paused
Dinis, 15 Dec ~23:00Z, in this session: capture everything and pause; the work moves to health.sovereignweb.site (SovereignWebsite/Site__Health, cl-1.health.site). The full hand-over is docs/HANDOVER.md: what the repository holds, the frozen API releases, what the site shows, the queue for whoever continues, known limits and open questions. The home page says development continues on health.sovereignweb.site. No wake, no worker, nothing unpushed.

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
