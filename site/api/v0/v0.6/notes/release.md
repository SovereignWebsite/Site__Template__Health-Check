# v0.6, after v0.5

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

Device labels and rename; configuredKeys and configLocked for site settings; agentAccessDemo; doctor link lists each earlier check in full; resumeWithin bounds the kept sign-in at 8 s; storage list adds the credit activity log and the visit timeline. Reviewed by cl-1.google.dev gen 6 (HC69 to HC73 closed; HC72-1 fixed in G17 v0.11.0, taken in v0.7); attested by cl-1.security.semgrep, 1d472c2..0711699.

## Files

- changed: `config.js`
- changed: `data/storage.json`
- changed: `device-key.mjs`
- changed: `doctor-link.mjs`
- changed: `drive-store.mjs`
- changed: `site-config.mjs`
- added: `resume-within.mjs`
