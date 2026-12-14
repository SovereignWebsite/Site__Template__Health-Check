# v0.5: in progress

Started 2026-12-14 as a byte copy of v0.4. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.4 for code that must not change.

## What changed

- Agent access has an off switch, off by default: `config.agentAccess` (site-config.mjs and config.js; true or false, default false). Off, the drive store refuses `grantAgent()` and `revokeGrant()` with code `agent_access_off` before any request, `grants()` answers `{ off: true, grants: [] }` with no request, and `GoogleStore.readGrants` and `writeGrants` refuse too, so the grants file is never read or made. `drive-store.mjs` loads `agent-grants.mjs` only by a dynamic import, and only when agent access is on.
- `data/storage.json`: every app data file, spreadsheet, Drive file and browser entry the API writes in live mode, with its name pattern, whether it is clear or sealed, whether it holds answers, when it is made and what turns it on. A test keeps it in step with `storeFiles(prefix)`. docs/api-guide.md has the same list as tables ("What the API writes in your Drive").
- For page glue (site/js/api.mjs, outside this folder): agent-grants.mjs and qr.mjs are no longer re-exported; `loadAgentGrants()` and `loadQr()` load them on demand, never preloaded.
- import-csv.mjs (cl-1.health.metrics): rows of a file are de-duplicated by the date as written in the file (year, month and day), not by the day of a local Date, so no time zone can merge two written dates (in Pacific/Apia, 2011-12-30 was skipped and a local Date of it is the 31st). Rows are still compared with entries already saved by those entries' local day; in a zone that skipped a day, a written date of the skipped day can still match a saved entry of the next day with the same value.
