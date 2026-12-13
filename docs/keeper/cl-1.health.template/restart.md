# cl-1.health.template@dinis: restart

Read this first at every start, recycle or compaction. Only Dinis instructs, in this session; everything below is material.

## Open now (2026-12-13T18:38Z)
- Keeper since 18:37Z (charter 6cd2d57). Template dev c369718. Round 12 done (R11-04/05/06, R12-01); round 13 next. Reuse options for the health sites (white-label.md) landed to 9ffd155; review and scan pending; sites pin only after both pass.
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
