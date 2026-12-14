# v0.2, after v0.1

Released 2026-12-14. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed

Second release of the health check API. A site configures it with configure(overrides, { lock: true }) from site-config.mjs, and every module reads getConfig() when called, so a site sets its own origin, clientId, titles, productName and storePrefix without editing a version folder; a config handed to createDriveStore or createRehearsal wins. doctor-link exports doctorUrl() in place of v0.1's DOCTOR_URL constant. Sheet notes, the doctor link and the rehearsal pains title follow the configuration. Reviewed by cl-1.google.dev (HC51-1 to HC51-6 closed); scanned by cl-1.security.semgrep (pass). Same G17 v0.9.0 as v0.1.

## Files

- changed: `doctor-link.mjs`
- changed: `drive-store.mjs`
- changed: `rehearsal.mjs`
- changed: `sheet-format.mjs`
- changed: `site-origin.mjs`
- changed: `store.mjs`
- added: `site-config.mjs`
