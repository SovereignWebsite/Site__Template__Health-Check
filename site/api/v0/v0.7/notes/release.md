# v0.7, after v0.6

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

G17 v0.11.0 (HC72-1 fixed: a late failed resume no longer removes a newer kept sign-in); resumeWithin aborts its signal on timeout and drive.resume/store.resume pass { signal }, an aborted resume clears nothing; storage list names v0.11.0's files. With page glue from the same commits: End session clears the visit timeline (HC88-1), the rehearsal's agent access follows the site, the family-profile test passes in live, rehearsal and example. Reviewed by cl-1.google.dev gen 6; attested by cl-1.security.semgrep, 902f427..1e5a136.

## Files

- changed: `config.js`
- changed: `data/storage.json`
- changed: `device.mjs`
- changed: `drive-store.mjs`
- changed: `resume-within.mjs`
- changed: `store.mjs`
- changed: `verify-release.mjs`
- added: `g17/v0.11.0/README.md`
- added: `g17/v0.11.0/appdata.mjs`
- added: `g17/v0.11.0/errors.mjs`
- added: `g17/v0.11.0/gmail.mjs`
- added: `g17/v0.11.0/identity.mjs`
- added: `g17/v0.11.0/index.mjs`
- added: `g17/v0.11.0/keystore.mjs`
- added: `g17/v0.11.0/manifest.json`
- added: `g17/v0.11.0/notes/release.md`
- added: `g17/v0.11.0/notes/security.md`
- added: `g17/v0.11.0/sheets.mjs`
- added: `g17/v0.11.0/tabseal.mjs`
- added: `g17/v0.11.0/token.mjs`
- removed: `g17/v0.10.0/README.md`
- removed: `g17/v0.10.0/appdata.mjs`
- removed: `g17/v0.10.0/errors.mjs`
- removed: `g17/v0.10.0/gmail.mjs`
- removed: `g17/v0.10.0/identity.mjs`
- removed: `g17/v0.10.0/index.mjs`
- removed: `g17/v0.10.0/keystore.mjs`
- removed: `g17/v0.10.0/manifest.json`
- removed: `g17/v0.10.0/notes/release.md`
- removed: `g17/v0.10.0/notes/security.md`
- removed: `g17/v0.10.0/sheets.mjs`
- removed: `g17/v0.10.0/tabseal.mjs`
- removed: `g17/v0.10.0/token.mjs`
