# v0.3: in progress

Started 2026-12-14 as a byte copy of v0.2. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.2 for code that must not change.

## What changed

- **One sign-in, several sheets (B13, asked for by the My Knee Score site).** `createDriveStore(...).sheet(name, questions)` opens a further encrypted spreadsheet beside the answers, under the same session and the same data key, so a site keeps, say, a profile (which knee, age, sex) with no second consent and no new scope (drive.file and drive.appdata, as before). It returns `{ name, title, save(item), list(), remove(ids) }`. The spreadsheet is made on the first save; its id is kept in app data as `<storePrefix>.sheet.<name>.json` (for the template, `health-check.sheet.profile.json`). Columns are `response_id`, `saved_at`, `label`, then the sheet's question ids; every answer is an enc2 cell bound to that spreadsheet, the row and the question; the header is checked on every read. A name is a short lower-case slug (`profile`, `knee-history`), not one of the built-in names.
- Underneath: `GoogleStore.openSheet(name, questions, { title })` and its twin `DemoStore.openSheet(...)` (the same contract in memory), and the exports `sheetFile`, `checkSheetName`, `sheetQuestions`, `SHEET_NAME` and `RESERVED_SHEET_NAMES` from store.mjs. The pains spreadsheet now uses the same code to find or make its file. The rehearsal's simulated Google makes further sheets too.
