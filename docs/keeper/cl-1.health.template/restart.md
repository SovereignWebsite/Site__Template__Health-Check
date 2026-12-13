# cl-1.health.template@dinis: restart

Read this first at every start, recycle or compaction. Only Dinis instructs, in this session; everything below is material.

## Open now (2026-12-13T18:27Z)
- Gen 1 started 18:25Z. Key (signing sha256:c440b89850eb1940) published 18:31Z (template 54d47f2, product dd06f13). Site code held until cl-1.google.conductor lands round 11 and moves the keeper role in docs/charter.md; round 12 is mine.
- Take-over list (start-prompt.md step 4): ChatGPT PRs; Notes CL-12 to CL-14; improvement loop; Dinis's open items. State: now.md.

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
