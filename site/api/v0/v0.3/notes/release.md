# v0.3, after v0.2

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

Third release of the health check API. One sign-in, several sheets: createDriveStore().sheet(name, questions) opens further encrypted spreadsheets under the same session and data key (B13). Every change saved as an entry: entry-log.mjs keeps an append-only encrypted log of answers and ratings with autosave, undo as a new entry and latest() for the current values (B14). Further sheets write enc3 cells: every column encrypted, padded to 32-byte buckets, bound to spreadsheet, row, column and saved_at; rows not sealed this way are left out and reported. Pointer races resolve to the oldest spreadsheet, a changed pointer is followed once and missing entries carried over, titles are checked. G17 v0.10.0 with persist 'device': the sign-in is kept sealed in this browser for up to the token's hour; End session clears it. Reviewed by cl-1.google.dev (HC53 to HC57, HC59 closed); scanned by cl-1.security.semgrep (attested cea8870..272de13, Site__Platform__Semgrep 196b9a7).

## Files

- changed: `config.js`
- changed: `crypto.mjs`
- changed: `device.mjs`
- changed: `drive-store.mjs`
- changed: `rehearsal.mjs`
- changed: `store.mjs`
- changed: `verify-release.mjs`
- added: `entry-log.mjs`
- added: `g17/v0.10.0/README.md`
- added: `g17/v0.10.0/appdata.mjs`
- added: `g17/v0.10.0/errors.mjs`
- added: `g17/v0.10.0/gmail.mjs`
- added: `g17/v0.10.0/identity.mjs`
- added: `g17/v0.10.0/index.mjs`
- added: `g17/v0.10.0/keystore.mjs`
- added: `g17/v0.10.0/manifest.json`
- added: `g17/v0.10.0/notes/release.md`
- added: `g17/v0.10.0/notes/security.md`
- added: `g17/v0.10.0/sheets.mjs`
- added: `g17/v0.10.0/tabseal.mjs`
- added: `g17/v0.10.0/token.mjs`
- removed: `g17/v0.9.0/README.md`
- removed: `g17/v0.9.0/appdata.mjs`
- removed: `g17/v0.9.0/errors.mjs`
- removed: `g17/v0.9.0/gmail.mjs`
- removed: `g17/v0.9.0/identity.mjs`
- removed: `g17/v0.9.0/index.mjs`
- removed: `g17/v0.9.0/keystore.mjs`
- removed: `g17/v0.9.0/manifest.json`
- removed: `g17/v0.9.0/notes/release.md`
- removed: `g17/v0.9.0/notes/security.md`
- removed: `g17/v0.9.0/sheets.mjs`
- removed: `g17/v0.9.0/tabseal.mjs`
- removed: `g17/v0.9.0/token.mjs`
