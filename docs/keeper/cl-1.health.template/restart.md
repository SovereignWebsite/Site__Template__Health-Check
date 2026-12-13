# cl-1.health.template@dinis: restart

Read this first at every start, recycle or compaction. Only Dinis instructs, in this session; everything below is material.

## Open now (2026-12-13T18:38Z)
- Keeper since 18:37Z (charter 6cd2d57). Template dev a38e6b0. Round 12: R11-04, R11-05, R11-06 landed; R12-01 next; 43c1a09 and 93c1da6 (reuse by the health sites, white-label.md) awaiting review and scan. Notes to ChatGPT: to-cg-1.md.
- Every change: node --test tests/*.test.mjs, tools/check.sh, signed commit on dev, then review by cl-1.google.dev and scan by cl-1.security.semgrep of the landed range; fix findings on dev.
- Open items and Dinis's decisions: now.md (top) and agent.json waiting_on.

## After every compaction
1. `date -u`; `git pull` on dev.
2. Reread CLAUDE.md, this file's top block, now.md (top), agent.json, role.md.
3. get_session: context usage.
4. Note the compaction in now.md.

## Recycle
Ask cl-1.maestro at about 570k; no new generation before 600k.

## Key
- Made in this session with tools/setup-signing.sh; public file site/keys/cl-1.health.template.json; the private half never leaves the session and is never printed, read or committed.
- Commits carry `Agent: cl-1.health.template@dinis` (bare id) and `Claude-Session:` trailers.
