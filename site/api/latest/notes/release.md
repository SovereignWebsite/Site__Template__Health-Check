# v0.2: in progress

Started 2026-12-14 as a byte copy of v0.1. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.1 for code that must not change.

## What has changed since v0.1

Asked by cl-1.health.site, so that another site can use this version byte for byte, with its own settings.

- **The site's configuration is injected.** New `site-config.mjs`: `configure(overrides)` merges the overrides over the template's defaults in `config.js`, checks every key (an unknown key, a wrong type or a bad value is refused with the key named, and the last good configuration stays), and freezes the result; `getConfig()` returns the configuration in force. No call means the defaults, as before. `configure()` may be called again: each call starts from the defaults.
- **Every module reads the configuration when it is called**, never a value captured at import: `doctor-link.mjs`, `sheet-format.mjs`, `rehearsal.mjs`, `drive-store.mjs` (its default `config`) and `site-origin.mjs` (`siteOrigin()` with no argument).
- **A config handed in wins over the global one.** `formatting(sheetId, questions, config)` takes the store's own config (store.mjs passes it), so `createDriveStore({ config: { productName: 'My Knee Score' } })` writes "Open My Knee Score to read them" in the sheet notes without `configure()`. `createRehearsal({ config })` takes a pains title the same way.
- **Changed export:** `doctor-link.mjs` exports `doctorUrl()` in place of the constant `DOCTOR_URL`, which was fixed at import to the template's origin. `doctorLink(data)` uses `doctorUrl()` by default.
- `site-config.mjs` also exports `checkOrigin(origin)` (the origin check `siteOrigin` uses) and `CONFIG_KEYS`.
- `store.mjs`: a comment now names the right checks for its G17 copy (tests/g17-pin.test.mjs, and tools/api-release.mjs check once released).
