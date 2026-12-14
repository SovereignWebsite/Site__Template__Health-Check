# v0.4, after v0.3

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

Fourth release of the health check API. Charts draw the full timeline (timeline() in entry-log.mjs: checks and entries, one point per change, a check and its own entries as one point). Import measurements from a CSV the person chooses (measures.mjs, import-csv.mjs, entry kind 'measure'; linear parsing, chunked import). Your own questions (question-overrides.mjs: hide, change, add; merged before every save). Your keys (person-keys.mjs, device-key.mjs: P-256 ECDH and ECDSA pairs in app data sealed with the data key, a non-extractable device key, a signed device list with revision and permanent removals). Agent access phase 1 (agent-grants.mjs, qr.mjs: the data key wrapped to an agent's key, signed grants list; no rotation yet). Reviewed by cl-1.google.dev (HC60 to HC67 closed); attested by cl-1.security.semgrep with no gap from 297da03 to 231bc9e.

## Files

- changed: `drive-store.mjs`
- changed: `entry-log.mjs`
- changed: `rehearsal.mjs`
- changed: `store.mjs`
- added: `agent-grants.mjs`
- added: `data/measures.json`
- added: `device-key.mjs`
- added: `import-csv.mjs`
- added: `measures.mjs`
- added: `person-keys.mjs`
- added: `qr.mjs`
- added: `question-overrides.mjs`
