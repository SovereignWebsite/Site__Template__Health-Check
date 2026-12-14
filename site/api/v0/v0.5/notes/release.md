# v0.5, after v0.4

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

Fifth release of the health check API. Agent access is off by default (config.agentAccess, exactly true to turn on): with it off no grant can be made, the data key's bytes are never read, the grants file is never created, an existing grants file is still listed and revocable, and agent-grants.mjs and qr.mjs load only when needed. data/storage.json lists every app-data file, spreadsheet, Drive file and browser store the API and pages use, with what turns each on (a test keeps it complete). CSV import de-duplicates by the date as written and by the exact instant for zoned times. Reviewed by cl-1.google.dev gen 6 (HC68 closed); attested by cl-1.security.semgrep, ceae0f9..e27c723.

## Files

- changed: `config.js`
- changed: `drive-store.mjs`
- changed: `import-csv.mjs`
- changed: `site-config.mjs`
- changed: `store.mjs`
- added: `data/storage.json`
