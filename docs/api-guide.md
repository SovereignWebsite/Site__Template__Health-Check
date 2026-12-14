# The API layout: versioned code other sites can use

A guide to how this site publishes its reusable code at `/api/`, written so that any static site can follow the same layout. It follows the conventions of pki.sgit.ai's `lib/` (one rule, a manifest per version, an index of versions) and the storyboards API's code immutability policy (a released folder is never edited; a change is a new version).

## The one rule

**Anything named `latest` moves; everything else is written once and never changed.**

## The folders

```
site/api/
  index.html            a short page for people: what is here, how to pin, latest moves
  index.json            every version, its status, and the sha256 of each released manifest
  latest/               a byte copy of the newest version folder (this site's pages import from here)
  v0/
    v0.1/               released: frozen for ever
      manifest.json     every file's bytes, sha256 and SRI hash, and an import map with integrity
      notes/release.md  what is in this version, and what changed since the last one
      notes/security.md what to know about its security
      store.mjs, drive-store.mjs, crypto.mjs, ...   the modules
      config.js         the template's default configuration
      data/             questions.json, questions.schema.json, body-map.json
      g17/v0.9.0/       the version's own copy of the G17 Google library, byte for byte
    v0.2/               released the same way: adds site-config.mjs (configure, getConfig)
    v0.3/               released the same way: several sheets, the entry log, enc3 cells; carries G17 v0.10.0
    v0.4/               released the same way: timeline, import, your questions, your keys, agent access (phase 1)
    v0.5/               released the same way: agent access off by default, data/storage.json
    v0.6/               in progress: started as a byte copy of v0.5; no manifest.json yet
                        (g17/v0.10.0/) in place of v0.9.0
```

The levels are the owner's: `/api/v0/` is the release line (breaking changes between lines), `/api/v0/v0.1/` an exact version. Only one version, the newest, may be in progress at a time.

### Self-contained versions

Every version folder holds everything it imports: its modules, its data files and its own copy of each library it uses (here G17: `g17/v0.9.0/` in v0.1 and v0.2, `g17/v0.10.0/` in v0.3). Every import and `new URL('./data/...', import.meta.url)` is relative and stays inside the folder; `node tools/api-release.mjs check` fails if one climbs out. So a pinned folder works from a page at any depth on this site, and from another site, and two versions never share a file.

A version is independent of every other: v0.2 is a copy of v0.1's files, not an import of them. When v0.2 is released, a page pinned to v0.1 still gets v0.1's bytes.

## The flow

1. **Release.** `node tools/api-release.mjs release v0.2 --notes "what changed"` writes `notes/release.md` (your words, and the list of files changed since the last release), `notes/security.md` (optional `--security "..."`), then `manifest.json`. From that moment the folder is frozen.
2. **Start the next one.** `node tools/api-release.mjs start v0.4` copies the newest release to the next folder, drops its manifest, writes `notes/release.md` saying it is in progress, and copies it to `latest/`. New work on the reusable code happens there.
3. **Edit, then sync.** After every edit to the version in progress, `node tools/api-release.mjs sync` copies it to `latest/` and rewrites `index.json`. Never edit `latest/` itself.
4. **Check.** `node tools/api-release.mjs check` (run by `tools/check.sh` before every push, and by `tests/api-release.test.mjs`):
   - every file in every released folder matches its manifest (bytes, sha256, SRI); a changed, added or removed file fails, with "released versions never change, make a new version";
   - a released manifest still hashes to the sha256 recorded in `index.json`;
   - `latest/` equals the newest version folder byte for byte (so `latest/` and the version in progress never drift);
   - `index.json` is what the tool would write;
   - no module imports from outside its version folder;
   - the version in progress is reported, with how many files changed since the last release.

All commands take `--api <dir>` to work on a copy (the tests do).

## manifest.json

```json
{
 "v": 1,
 "kind": "health-check/api/v1",
 "version": "v0.1",
 "immutable": true,
 "released": "2026-12-14",
 "base": "/api/v0/v0.1/",
 "rule": "anything named latest moves; everything else is written once and never changed",
 "files": [
  {
   "path": "body-score.mjs",
   "bytes": 9703,
   "sha256": "c83bc0cdb928a0fda64d7a5357d0d4c317f33b3b1fea437499d9e085324786ef",
   "sri": "sha384-tWFVl6Rzs8APabY456Ej23CFK0bBWeFQ+TRbL7aAPbvKHROKgHQ4hy3gtu5gCqBI"
  }
 ],
 "importmap": {
  "imports": { "health-check/": "/api/v0/v0.1/" },
  "integrity": { "/api/v0/v0.1/body-score.mjs": "sha384-tWFVl6Rzs8APabY456Ej23CFK0bBWeFQ+TRbL7aAPbvKHROKgHQ4hy3gtu5gCqBI" }
 }
}
```

`files` lists every file in the folder but the manifest itself, notes and data included. `importmap.integrity` covers every script.

## index.json

```json
{
 "v": 1,
 "rule": "anything named latest moves; everything else is written once and never changed",
 "latest": { "path": "/api/latest/", "version": "v0.3", "status": "in progress" },
 "newest_release": "v0.2",
 "versions": [
  { "version": "v0.3", "path": "/api/v0/v0.3/", "status": "in progress" },
  { "version": "v0.2", "path": "/api/v0/v0.2/", "status": "released", "released": "2026-12-14",
    "manifest": "/api/v0/v0.2/manifest.json", "manifest_sha256": "..." },
  { "version": "v0.1", "path": "/api/v0/v0.1/", "status": "released", "released": "2026-12-14",
    "manifest": "/api/v0/v0.1/manifest.json", "manifest_sha256": "..." }
 ]
}
```

## Using it from a page

**Pin an exact version** when the code must not change under you. Import from the exact folder, and give the browser the integrity of each file, from that version's manifest, in an import map:

```html
<script type="importmap">
{ "imports": { "health-check/": "https://health-check.template.sovereignweb.site/api/v0/v0.1/" },
  "integrity": { "https://health-check.template.sovereignweb.site/api/v0/v0.1/store.mjs": "sha384-..." } }
</script>
<script type="module">
  import { createDriveStore } from 'health-check/drive-store.mjs';
</script>
```

An inline import map needs a CSP that allows it (a hash in `script-src`); without one, import by the full URL and check the files against the manifest in a test, as this site does for G17 (`verify-release.mjs` checks G17's manifest and each file's SHA-384 before anything imports it, then binds the module map with `<link rel="modulepreload" integrity>`). Another origin also needs the files served with CORS (GitHub Pages sends `Access-Control-Allow-Origin: *`) and that origin in your `script-src` and `connect-src`.

**Take latest** (`/api/latest/`) when you want every change, including the version in progress. This site does that for its own pages, through one file (below).

## One import file per site: site/js/api.mjs

No page module imports `../api/` itself. Every one imports from `site/js/api.mjs`, which re-exports the API one line per module (`export * from '../api/latest/questionnaire.mjs';` and so on, with no name clashes), the data files' URLs (`QUESTIONS_URL`, `BODY_MAP_URL`) and three loaders for the Google tier. `tests/site-config.test.mjs` fails if any other page module reaches `../api/`.

So a site that copies the pages pins a version by changing that one file: replace `../api/latest/` with `../api/v0/v0.2/` (or another site's `https://.../api/v0/v0.2/`) on each of its lines.

**The Google tier is loaded on demand.** `store.mjs`, `drive-store.mjs` and G17 are not re-exported statically: `api.mjs` exports `loadStore()`, `loadDriveStore()` and `loadG17()` (each `import(/* preload if imported */ '...')`), and the page modules that need them take them with a top-level `await` (`const { createDriveStore } = await loadDriveStore();`). Two reasons: the visit checks G17's manifest and every file's hash before it imports G17 (`verify-release.mjs`; the loaders themselves do not verify, so the check page, demo and admin mapping load G17 without that step, as before; review HC51-5), and the many pages that use only the light part (the meter on every article) never download it. The build preloads a loader's module graph, without running it, only on the pages whose code imports that loader by name (`tools/stamp-assets.mjs`), so the visit still preloads the store and G17 and an article does not.

## Configuring a site: configure()

`config.js` holds the template's defaults. Since v0.2 a site sets its own values without editing a version folder: `site-config.mjs` exports `configure(overrides)` and `getConfig()`, and every module reads `getConfig()` when it is called, never at import.

```js
// site/js/api.mjs, after the re-exports: the SAME prefix as every other line of this file
import { configure } from '../api/v0/v0.2/site-config.mjs';
configure({ origin: 'https://example.health.site', productName: 'Example check', painTitle: 'Example check pains', storePrefix: 'example' }, { lock: true });
```

Use the same prefix for configure() as for every re-export in api.mjs (all `../api/v0/v0.2/`, or all `../api/latest/`): a different URL is a separate module instance, so a configure() imported from another prefix silently would not reach the modules the pages use (review HC51-6). `{ lock: true }` refuses any later configure() on the page.

- Call it once, in `api.mjs`: that module's body runs after the API's modules and before any page module that imports it, so page code that reads the configuration at load (`visit-config.mjs`) sees the site's values. The template calls nothing and gets the defaults.
- Only the keys that differ: the rest keep their defaults. Leave a key out to keep its default; an explicit `undefined` is refused. The keys are `mode`, `origin`, `clientId`, `clientProject`, `spreadsheetTitle`, `painTitle`, `productName`, `visitLabel`, `storePrefix`, `responseLabel`, `labelRule`, `staySignedIn`, `sharing`, `agentAccess` (v0.5, default `false`: see Agent access) and `agentAccessDemo` (v0.6, default `false`: show the agent access flow in the rehearsal and examples, fictional and in memory only) (`CONFIG_KEYS`). An unknown key (a typo), a wrong type or a bad value (an origin with a slash or a port, a store prefix ending in data) is refused with the key named, and the last good configuration stays.
- The result is frozen. A later call starts again from the defaults (the tests use this; `configure()` with no argument restores them).
- A config handed in wins over the global one: `createDriveStore({ config })` and `createStore(config)` use their own `productName` in the sheet notes, and `createRehearsal({ config })` its own `painTitle`, whatever `configure()` set.
- In v0.2, `doctor-link.mjs` exports `doctorUrl()` (from the configured origin) in place of v0.1's `DOCTOR_URL` constant.

## One sign-in, several sheets: sheet(name, questions)

Since v0.3 (plan item B13), a site keeps more than its answers under the one sign-in: the drive store opens a further encrypted spreadsheet by name, with the same session and the same data key. No new scope (drive.file makes the spreadsheet, drive.appdata holds its pointer) and no second consent.

```js
const drive = createDriveStore({ clientId, questions });
await drive.signIn();                       // from a click
await drive.grantDrive();
const profile = drive.sheet('profile', [
  { id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] },
  { id: 'age', type: 'number', min: 18, max: 120, step: 1 },
]);
await profile.save({ id: 'profile-1', savedAt: '2026-12-14T10:00:00.000Z', label: 'Test Person 01 (synthetic)',
  answers: { knee: 'left', age: 41 } });   // -> { created: true }
await profile.list();                       // -> [{ id, savedAt, label, answers }]
await profile.remove(['profile-1']);        // -> { removed: 1, rows: [] }
```

- `sheet()` works only after sign-in (`sign_in` otherwise). A handle belongs to that sign-in: after a sign-out or another account, open it again.
- The spreadsheet is made on the first save (title: the product name and the sheet name, such as "Health check profile"; `sheet(name, questions, { title })` sets another). Its id is kept in app data as `<storePrefix>.sheet.<name>.json`. A prefix and a name hold no dot, so these files never meet another site's, another sheet's or the built-in ones (review M1's rule stays).
- Names are short lower-case slugs (`/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/`, at most 32), never `responses`, `answers`, `pains`, `data`, `key`, `data-key`, `config`, `pains-config` or `sheet`.
- Columns are `response_id`, `saved_at`, `label`, then the sheet's question ids. Every answer is an enc3 cell (an empty one too, padded; see the entry log below), bound to that spreadsheet, the row, the question and the row's `saved_at`; a row with any other cell (blank, clear, or enc2 from before) is left out of `list()` and named in its `skipped` (review HC58-1), never trusted. The header is checked on every read: different questions for the same name are refused, never written over.
- Rows are held to the same rules as checks: every question answered and valid, the label rule, saved once (the same id with different answers is a conflict).
- Under the drive store: `GoogleStore.openSheet(name, questions, { title })` and the in-memory twin `DemoStore.openSheet(...)`, with `find()`, `save(resp)`, `list()` and `remove(ids)`. `DemoStore` takes `{ questions, storePrefix }` and names its pointers with that prefix, as `GoogleStore` does (`createStore(config, ...)` passes `config.storePrefix`).
- One row check for both layers: `sheetRowOk(questions, item, labelRule)` from store.mjs. An id, a time, a label of at most 120 characters, a key for every question and no other, each answer valid; a question with `optional: true` may be empty.
- Two tabs or devices saving first at once (review HC53-1): each makes a spreadsheet and writes a pointer, then lists the pointers of that name again and both use the oldest (by Drive's `createdTime`, then by file id; Drive's own list order is never trusted). No row goes to a spreadsheet the pointer does not name. A spreadsheet made in vain is not trashed: `save()` and `append()` give it as `unused`, and `GoogleStore.unusedSheets` lists it, `{ file, spreadsheetId }`, for the person to remove in Drive. The same holds for the pains pointer. Only these pointers are resolved this way; two key files, or two answers pointers, are still refused.
- A handle remembers the spreadsheet it first found. The pointer is read again before every append and delete; if it now names another spreadsheet, or is gone, the call is refused with `sheet_changed` ("Reload the page, then try again") and nothing is written. `appendPainRows(id, rows)` does the same for the pains.
- `reopen()` (review HC56-2) reads the pointer again and follows it: `{ changed }` from the drive store, `{ id, changed }` from `openSheet`. A pointer gone is still `sheet_changed`. The spreadsheet used before is remembered, and `former()` reads its rows (`{ items, unreadable }` from the drive store, each row checked as `list()` checks one; `unreadable`: how many earlier spreadsheets could not be read). Nothing is copied or deleted by these calls; the entry log uses them to carry its entries over (below). `DemoStore` has both, as no-ops.
- The spreadsheet a pointer names must carry the expected title (review HC53-2): the default "<product name> <sheet name>", or the pains title. Otherwise `wrong_sheet` (the drive store reports it as `invalid_record`). A title the site gives (`sheet(name, questions, { title })`, `config.painTitle`) is checked the same way. G17 creates spreadsheets through the Sheets API, which sets no Drive `appProperties`, so the title is the only marker; a person who renames a further sheet in Drive sees the refusal until they name it back. The pains sheet existed before this check (review HC56-1): under another title (renamed in Drive, or a site that changed `config.painTitle`) it is still accepted when its header row is exactly `_row` and the pains columns.

## Every change as an entry: entry-log.mjs

Since v0.3 (plan item B14, Dinis, 14 Dec 2026), each answer or rating the person changes is saved as an entry in an append-only log, on B13's sheet mechanism: a further encrypted spreadsheet named `entries`.

```js
import { createEntryLog, memorySheet, latest, fromCheck, ENTRY_SHEET, ENTRY_QUESTIONS } from '../api/latest/entry-log.mjs';
const log = createEntryLog({ questions, map: () => bodyMap, label: 'Synthetic test entry' }); // debounceMs: 800
log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));     // after sign-in and Drive; memorySheet() in a rehearsal
log.onStatus(s => show(s.state, s.at));                    // 'idle' | 'local' | 'saving' | 'saved' | 'error'
log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 4, previous: 6, source: 'digital-me' });
await log.load();                                          // the entries already saved
latest(log.list());                                        // { answers: { id: { value, at, source } }, pains: [...] }
```

- `record(entry)`: `kind` is `answer` (target: a question id, value one it accepts) or `pain` (target: a body map area id, `symptom` one of `kindsFor(map, area)`, value a whole number 0 to 10). `value` or `previous` null means none (a cleared rating, or nothing before). `source` is `digital-me`, `check` (with `checkId`), `import`, `edit` or `undo`. It is checked, given an id and `savedAt`, and queued; an invalid entry throws `EntryLogError` (`invalid_entry`).
- Saving: after `debounceMs` without a new entry, everything queued goes in one append of several rows. Never more than one append in flight. A failed append keeps its entries and goes again only on `retry()` (the person's action) or the next `record()`; a `busy` drive store (another Google operation) waits for the next pause. `settle()` resolves when nothing is in flight; `flush()` saves at once.
- Before `attach()`, entries stay in memory (state `local`): no browser storage. `detach()` keeps them; `reset()` forgets them.
- Set up again in another tab or on another device (`sheet_changed`, review HC56-2): if the attached sheet has `reopen()` (a `drive.sheet(...)` handle does; pass it through any wrapper), the log follows the pointer once by itself, reads the spreadsheet it names now, and sends (in appends of at most `MAX_APPEND` rows) every entry that is not there yet, by id: those queued, those it read or saved in this page, and those `former()` reads from the spreadsheet used before. Nothing is lost and nothing is sent twice; the earlier spreadsheet is left as it was. `load()` does the same, putting what is missing in the queue. If following fails, the error is shown and `retry()` follows again. If an append fails part way through the carrying (review HC61-4), the rows already sent count as saved there, and every carried entry not sent yet is put in the queue, so the next flush or `retry()` sends it to the new spreadsheet. `status.moved` counts the entries carried over, `status.unreadable` the earlier spreadsheets that could not be read (only entries the log held in memory are carried from those).
- The log never edits or deletes an entry: a correction or an undo is a new entry.
- `latest(entries)` folds entries, newest wins; `fromCheck(check, pains)` reads a saved check as entries (not stored), to fold checks that the log has no entries for.
- `timeline(entries, checks, { pains, since })` (v0.4) is what charts draw: the saved checks and the log as one series, oldest first, one point per change. Each point is `{ id, kind: 'check' | 'entry', at, savedAt, checkId, source, answers, locked, pains, entries, folded }`. A check point carries its own answers and ratings (`pains[check.id]`, or else its own `check` entries), and every `check` entry that names it, so a check and its own entries are one point. A `check` entry whose check is not in `checks` (deleted, or not read yet) is left out. An entry point carries only its own value (`answers: { [question]: value }` or `pains: [{ area, kind, level }]`; a cleared rating has `level: null`), so an answer changed on Tuesday is a point on Tuesday.
- The double point: for each value a check carries, the most recent entry for that same answer or area and symptom (from `digital-me`, `edit` or `undo`: `FOLD_SOURCES`; never `import`), before the check or at most a minute after it, is folded into the check when it has the same value, was made in this session (at or after `since`, the time the page opened) or within a minute of the check, and no other check carrying that value lies between them. The check is then the one point and the entry is listed in its `folded`. Only charts fold: the change log lists every entry. The visit passes `since` as the time it was opened, so a rating tapped and then saved in a check shows once in Over time, as the Visit.
- Columns: `response_id` (the entry id), `saved_at`, `label`, then `kind`, `target`, `symptom`, `value`, `previous`, `source`, `check_id`. Every value is an enc3 cell (review HC54-3, HC54-4): "none" is encrypted too (as null), so an empty cell no longer tells an answer from a rating; the value is padded with spaces to a multiple of 32 bytes before encryption, so a cell's length no longer shows the value's; and each cell is bound to the spreadsheet, the entry, the column and the row's `saved_at`. A row that is not sealed this way (enc2 from before, or a cell blanked or replaced in Drive) is left out and listed in `log.skipped` (review HC58-1); the main answers sheet keeps reading enc2. Every further sheet (`sheet(name, ...)`) is written this way.
- Order: `latest()` takes the newest by `observedAt` (v0.4; for answers and ratings that is their `saved_at`), then `saved_at`, which each device stamps from its own clock. Two devices with clocks apart fold in the order their clocks say. `saved_at` cannot be changed in the sheet without the row failing to open (enc3 rows).
- A lost reply: after an append fails, the next append (from this log, or from a sheet handle opened after `detach()`, a sign-out and a new sign-in) first reads what is there and sends only the entries missing. The drive store remembers this per account and sheet, not per handle. A row found twice with the same content is read as one; the same id with other content fails the read (`invalid_record`).
- `load()` checks each row again as an entry (`checkStoredEntry`, against the questions and the body map as far as they are known). A row that opens but is not a valid entry is left out and listed in `log.skipped` (`[{ id, message }]`, and `status.skipped`), so one bad row does not hide the rest. A row that will not open (a moved or changed cell) still fails the load. The visit's "Every change" says how many rows were left out (review HC56-3).
- Underneath: `drive.sheet(name, questions).append(items)` (several rows in one request; reads nothing first unless the last append failed, so a lost reply is not saved twice) and `openSheet(...).append(resps)` on `GoogleStore` and `DemoStore`. A sheet question with `optional: true` may be null; every key is still given.

## Measurements and import (v0.4): measures.mjs, import-csv.mjs

Plan item B7 (Dinis, 13 Dec 2026: "import data (weight)"). A person imports weight and other numeric series from a CSV file they choose; each value becomes a dated entry in the change log. The file is read in the browser (the page uses `FileReader`); nothing is uploaded, and only the values reach the person's Drive, encrypted, as entries.

```js
import { MEASURES, planImport, createEntryLog } from '../api/latest/...';   // through site/js/api.mjs in this site
const plan = planImport(text, { existing: log.list() });     // pure: the file's text in, a plan out
// plan.columns, plan.dateColumn, plan.dateFormat, plan.ambiguous, plan.preview, plan.skipped, plan.duplicates, plan.error
log.recordMany(plan.entries);                                 // all or none, at most MAX_RECORD (5000); saved MAX_APPEND (500) rows an append
```

A file's rows can give up to four values each, so a plan can hold more entries than one `recordMany()` takes. The site's import panel (`site/js/import-view.mjs`) records them with `importEntries(log, entries, { onProgress })`: chunks of at most `MAX_RECORD`, each all or none, each saved before the next is recorded, so a failed save stops the import; `importSummary(result, { live })` says how many values are saved, how many are recorded but not saved (Retry saves them) and how many were not imported (choosing the file again imports only those, as the rest are already in the log). The panel refuses to read a file until the page's `prepare()` has read the change log (review HC61-3): de-duplication against a log that failed to load would compare against nothing. It shows the reason and a Retry.

- `measures.mjs`: `MEASURES`, a fixed catalogue (also `data/measures.json`): `weight_kg` (20 to 300 kg, step 0.1), `resting_heart_rate_bpm` (30 to 220 bpm, step 1), `sleep_hours` (0 to 24 hours, step 0.25), `steps_per_day` (0 to 100000, step 1), each with `label`, `unit`, `min`, `max`, `step`. `measureById`, `measureValueOk` (in range and on the step), `toStep`, `formatMeasure`. A new measure is a new API version.
- A new entry kind, `measure`: `target` is a measure id, `value` a number `measureValueOk` accepts (or null), `symptom` empty, never from a check, and `observedAt` the ISO time the reading was taken (from 1900 on). `savedAt` stays when it was recorded. Only a measure may have an `observedAt` other than its `savedAt`; `record()` and `recordMany()` give every other entry `observedAt = savedAt`. `validateEntry` and `checkStoredEntry` check all of this; a stored measure that fails is left out of `list()` and counted in `log.skipped`.
- The sheet's columns do not change. The entries sheet's header is checked exactly on every read (`headedSheets`), so a new column would make every existing "entries" spreadsheet fail to open. Instead a measure's `value` cell holds `{ value, observedAt }` (encrypted like every cell, and bound to its `saved_at`); every other row's value cell is unchanged, and every row read back without its own date (all rows written before v0.4) has `observedAt = saved_at` (`fromItem`). A v0.3 page reading a v0.4 log skips measure rows (an unknown kind), never fails on them.
- `latest()` and `timeline()` order by `observedAt`: a weight imported today for 3 January is a point on 3 January (`at`), and does not replace a weight taken yesterday. `latest()` adds `measures: [{ measure, value, at, savedAt, source }]`; each timeline point adds `measures` (`[{ measure, value }]` on a measure's entry point, `[]` elsewhere). An imported value is never folded into a check.
- `recordMany(list)`: up to `MAX_RECORD` (5000) entries, every one checked first; if one is refused none is kept (`EntryLogError`, with `index`). They share one `savedAt`. The log's appends now take at most `MAX_APPEND` (500) rows each (the drive store's limit); a longer queue goes in several appends, one after another.
- `import-csv.mjs`: `planImport(text, { mapping, dateFormat, existing, maxRows, now })`. It finds the date column (by header, else by its cells), reads ISO (`2026-01-03`, `2026-01-03 07:30`, with a zone or not), `DD/MM/YYYY` and `MM/DD/YYYY` (with `/`, `-` or `.`, and an optional time). Dates that read both ways (every day 12 or less) are refused until the person passes `dateFormat` (`'dmy'`, `'mdy'` or `'iso'`). Columns map to measures by header (weight, kg, lbs or pounds, heart rate, pulse, bpm, steps, sleep, minutes), or by the person's `mapping` (`{ [column]: 'weight_kg:lb' }`, `''` to leave a column out); pounds and minutes are converted, and values rounded to the measure's step (`plan.rounded`). A date alone is noon local time; a time without a zone is local time. Rows past `maxRows` (5000) are not read (`plan.capped`); a file over 2 MB is refused. Each skipped row or cell is in `plan.skipped` with its line and reason (no date, an unreadable or future date, not a number, a cell that starts with a digit and is longer than `MAX_NUMBER_CHARS` (32) characters, out of range). A date cell longer than `MAX_DATE_CHARS` (40) is not read as a date. A quote that opens a cell and is never closed is an error naming its line (`plan.error`), and nothing is imported, rather than the rest of the file becoming one cell (review HC61-6). Every pattern a cell meets is linear: the number and its unit are split by hand and matched by patterns whose parts never overlap, so a worst-case cell of 200 000 characters parses in milliseconds (review HC61-1; `tests/review-hc61.test.mjs` times them). A value already in `existing` (the same measure, observed day and value) or repeated in the file is left out and counted in `plan.duplicates`. Within the file (v0.5), rows are compared by the date as written (year, month, day), and a time written with its zone (Z or an offset) also by its exact instant, so one moment written with two offsets (`2026-01-03T23:30-05:00` and `2026-01-04T04:30Z`, same value) is one entry (review HC68-3). Cells are only parsed as dates or numbers, never evaluated, and no cell's text reaches an entry.

## Your own questions (v0.4): question-overrides.mjs

Plan item B10, decided by the owner (R8-01, R1-05: "customisable questions"). The person hides, changes (wording, range, body areas) or adds questions. The change is one override document in their Drive app data, as the Digital Me admin keeps its mapping overrides; the template's questions stay the default, and no document (or an empty one) is the template exactly.

```js
import { createQuestionOverrides, memoryOverrides, applyOverrides, validateOverrides } from '../api/latest/question-overrides.mjs';
const own = createQuestionOverrides({ questions, map: () => bodyMap });     // the template's questions
own.attach({ read: () => drive.questionOverrides(), readVersioned: () => drive.questionOverrides({ withVersion: true }),
  write: (d, options) => drive.saveQuestionOverrides(d, options) });   // memoryOverrides() in a rehearsal
await own.load();                       // read before the change log is loaded, so entries for added questions read as valid
own.onChange(e => use(e));              // e: { questions, all, history, map, hidden, overrides }
own.hide('caffeine_drinks'); own.change('sleep_hours', { text: '...', min: 4, max: 12 }); own.add({ text, type: 'number', min: 0, max: 50, step: 1 });
own.onStatus(s => show(s.state));       // the entry log's words: 'idle' | 'local' | 'saving' | 'saved' | 'error'
const log = createEntryLog({ questions: () => e.all, history: () => e.history, map, label });
```

- The document: `{ version: 1, hidden: [ids], changed: { [template id]: { text?, min?, max?, step?, unit?, areas? } }, added: [{ id, text, type, ...range or options, areas? }] }`. `validateOverrides(doc, { questions, map })` checks it strictly and returns a clean copy (changes that change nothing are left out), or throws `QuestionOverrideError` (`invalid_overrides`) with a plain message.
- Added questions: `id` is `my-` and lower-case letters, digits and single hyphens (at most 48), never a template id; `type` is `number` (`min`, `max`, `step` from 0.001, the highest reached in steps from the lowest, at most 100 000 steps, values within plus or minus a million, optional `unit`), `scale` (from 0 or 1 to 3 to 10, optional `labels: { min, max }`) or `choice` (2 to 8 `options` `{ value, label }`, best first, as in questions.json). At most `MAX_ADDED` (40). An added question is never removed, only hidden, so its entries stay readable; its type never changes.
- Template questions: `text` (at most `MAX_TEXT`, 200 characters, no control characters, and no bidirectional controls or zero-width characters: U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069, U+FEFF, refused in every text the person writes), `unit`, `areas`, and for numbers and ratings a range that only narrows: `min` and `max` inside the template's, `step` a whole multiple of the template's, on its grid (a rating keeps step 1). The grid checks are exact: every number of one check is scaled by the same power of ten to a whole number and compared by remainder, with no tolerance; the person's numbers have at most 6 decimal places. Every answer the narrowed question accepts still fits the answers sheet's column, whose header is fixed (`FIXED_COLUMNS` and the template's ids, checked on every read). For a wider range, the person adds a question of their own.
- `areas`: up to 12 `{ area, weight 0..1, better 'high' | 'low' }`, each area once and in the map (checked by form only while the map has not loaded).
- `applyOverrides(questions, map, doc)` -> `questions` (to ask: the template's not hidden, with their changes, then the added ones not hidden, in section `ADDED_SECTION`, marked `added: true`), `all` (with the hidden ones, marked `hidden: true`), `history` (what a stored entry is checked against: the template's own questions, and each added question marked `recorded`, so an answer given before its range or options changed still reads), `map` (the body map with the changed and added links). The template's questions and the map are never changed.
- Answers: a check keeps exactly the template's questions. An answer to an added question is an entry in the change log (`kind: 'answer'`, `target` its id), checked against `all` on `record()`; `createEntryLog` now takes `questions` (and the new `history`) as arrays or functions. A hidden question is not asked; its answers in checks and the log stay and are shown. The visit carries a hidden question's latest value into a full check when it has one, and otherwise says why a full check cannot be saved.
- Storage: `storeFiles(prefix).questions` is `<prefix>.questions.json` (`health-check.questions.json`). `GoogleStore.readQuestionOverrides()` (the object or null) and `writeQuestionOverrides(doc)` (a JSON object of version 1, at most `QUESTIONS_MAX_BYTES`, 64 KB measured in UTF-8 bytes, as `validateOverrides` measures `MAX_BYTES`) read and write it in app data; the drive store has `questionOverrides()` and `saveQuestionOverrides(doc)`; `DemoStore` has the same two in memory. `readQuestionOverrides({ withVersion: true })` gives `{ doc, version }`, the version being Drive's `modifiedTime` (the guarded app data list now asks for it beside `createdTime`; `null` when there is no file), and `writeQuestionOverrides(doc, { expect: version })` writes nothing, code `changed`, when the file's `modifiedTime` is no longer that (or a file now exists where there was none). The drive store passes both through (`questionOverrides({ withVersion: true })`, `saveQuestionOverrides(doc, { expect })`, its error code `changed`); the DemoStore, `memoryOverrides()` and the rehearsal's in-memory Google keep a version the same way. Drive has no conditional write for app data, so the check is made just before the write; the merge below covers the moment between. It is plain JSON, as the sheet pointers and the admin's mapping file are: app data is readable only by this site's sign-in, and the data key that opens the sheets is kept there too, so encrypting this file with it would keep it from no one who could read it. It holds wording, ranges and links; an answer is never written to it, but the wording a person writes can itself be health information, and the privacy page says so. It is the only app data file that is ever replaced (a PATCH, through its own guard; every other file is still written once); two first writes at once may make two, and the oldest is used.
- `createQuestionOverrides`: each change is checked whole, applied at once (`onChange`) and saved after `debounceMs` (300 ms), one write at a time; a `busy` drive store waits and tries again; a failed write shows `error` and `retry()` tries again with every change not yet saved. A saved file that is not valid is never written over: the template is used, `unreadable` is true, and every change is refused until `startOver()`.
- Two tabs or devices (review HC62-1): a change is kept as a delta (hide, show, change these fields, restore, add, update), never as a whole document. Every save reads the file again (`readVersioned()` when the backend has it, else `read()`), applies the changes not yet saved on top of that fresh copy, and writes the result with `{ expect: version }`: `hidden` and `changed` merge per id (a `change` sets only the fields it gives, so a field changed elsewhere stays), and questions of your own join by id. A question of your own this page knows is never dropped: one missing from the fresh copy (written over by an older version) is put back, hidden if it is hidden here. The same question of your own changed here and elsewhere since this page read it, or a change that no longer fits the fresh copy, is refused with `error` code `changed_elsewhere` and a plain message to reload; nothing is written. A write refused with code `changed` (the file changed between the read and the write) is read, merged and written once more. What was saved becomes the document here, with any later change on top, so the other device's changes show.
- Answers to your own questions never drop out of the change log (review HC62-2). The controller remembers every question of your own it has seen (read, added, changed, or salvaged from a file it cannot read as a whole), and `effective().history` holds each one the document does not, marked `recorded`; `reset()` forgets them. `startOver()` keeps every question of your own, hidden (`hidden` lists them; `changed` is emptied), rather than deleting the definitions. `checkStoredEntry` reads an answer whose target is a `my-` id that the questions given do not hold (the file failed to load) by its kind only (a number, or a choice value) instead of leaving it out; the change log names it "Your own question (my-...)" with its value as saved. `createEntryLog` has `reparse()`: the rows the last `load()` left out as not valid are checked again against the questions and map as they are now, and each that now passes is listed; the visit calls it after each load or change of the questions.

## Your keys (v0.4): person-keys.mjs, device-key.mjs

Plan item B2, decided by the owner on 13 Dec 2026 ("two key pairs: one for the person, kept in Drive app data; one for the device, kept in the browser, its private key never exposed. Rekeying everything is the way to shut others out later; keep it simple for now"). WebCrypto only, P-256 throughout.

```js
import { createPersonKeys, fingerprint, showFingerprint, sign, verify, wrapTo, unwrapWith, personKeysRecord, openPersonKeys } from '../api/latest/person-keys.mjs';
import { deviceKey, forgetDeviceKey, memoryDeviceStore } from '../api/latest/device-key.mjs';
const keys = await drive.keys();          // { person, device, devices, devicesTrusted, devicesStale, waiting }; made once the account has a data key
showFingerprint(keys.person.ecdh.fingerprint);   // 'a1b2 c3d4 ...' (the first 32 hex characters, in groups of four)
const wrapped = await wrapTo(agentPublicJwk, dataKeyBytes, 'data-key');   // B6: hand the data key to an agent
const bytes = await unwrapWith(agentPrivateKey, wrapped, 'data-key');
const me = await deviceKey();             // this browser's key: { publicJwk, fingerprint, created, sign(data, context) }
await drive.forgetThisDevice();           // marks it removed in the device list, then deletes it here
```

- **The person's pairs.** `createPersonKeys()` gives `{ ecdh: { publicJwk, privateJwk }, ecdsa: { publicJwk, privateJwk } }`: ECDH to encrypt to the person, ECDSA (SHA-256) to sign. `personKeysRecord(keys, dataKey, created)` makes the stored record `{ version: 1, kind: 'health-check-person-keys', created, ecdh: { publicJwk, fingerprint }, ecdsa: { publicJwk, fingerprint }, sealed }`: the private halves are one enc3 value (`crypto.mjs` `sealField`) under the data key, its additional data `health-check/cell/v2`, `person-keys`, the ECDH fingerprint, the ECDSA fingerprint and `created`, one per line, so swapping a public half, the sealed part or the time makes it fail to open. `openPersonKeys(record, dataKey)` checks every part and gives each private half back as a non-extractable key; `publicPersonKeys(record)` checks the clear part only. Each private half must belong to its public half (review HC65-2): `x` and `y` must match, and so must `d`, which a JWK does not tie to them and not every browser checks on import. `privateMatchesPublic(privateKey, publicJwk, use)` checks it by a round trip: for ECDSA it signs 32 random bytes and verifies them with the public key; for ECDH it derives with a fresh ephemeral pair both ways (the private key with the ephemeral public key, the ephemeral private key with the public key) and compares the two secrets. `personKeysRecord`, `openPersonKeys` and `resealPersonKeys` refuse a private half that fails it (`jwk_format` when making a record, `person_keys_open_failed` when opening one).
- **JWKs** are checked strictly (`checkJwk(jwk, 'ecdh' | 'ecdsa', 'public' | 'private')`): `kty` EC, `crv` P-256, `x`, `y` (and `d`) as 43 base64url characters in canonical form, `key_ops` exactly `[]` / `['deriveBits']` (ECDH) or `['verify']` / `['sign']` (ECDSA), `ext` only `true`, no other field; a point off the curve fails at import. The canonical copy is `{ kty, crv, x, y, [d], key_ops }`. Canonical form (review HC64-1): 32 bytes take 43 base64url characters, and the last one holds 4 bits of the key and 2 unused bits, so four spellings decode to the same key. Only the spelling with the unused bits zero is accepted, a last character in `CANONICAL_LAST` (`AEIMQUYcgkosw048`), so one key never has two fingerprints. `exportedJwk(jwk, use, part)` is for a JWK this page has just exported from a key it made itself (`createPersonKeys`, the wrap's ephemeral key, the device key): it drops the browser's own `key_ops` and `ext` and sets them from the use, and checks every other field as `checkJwk` does; a JWK from anywhere else goes through `checkJwk`, strict. Chromium 158 (headless, Playwright) exports `key_ops` `[]` for an ECDH public key and `['verify']` for an ECDSA one, and its keys pass `checkJwk` as they are; Safari and Firefox were not checked, which is why the page's own exports are read through `exportedJwk`.
- **Fingerprints**: `fingerprint(publicJwk)` is the SHA-256 of the RFC 7638 form `{"crv":"P-256","kty":"EC","x":"...","y":"..."}`, with `x` and `y` decoded and encoded again so only the 32 bytes count, shown as 64 lower-case hex characters. That is not RFC 7638's own base64url form of the thumbprint: the same hash, written in hex. It is independent of field order and `key_ops`, and a key spelt in a non-canonical form is refused rather than given a second fingerprint; `showFingerprint(fp)` shows its first 32 in eight groups of four.
- **Signing**: `sign(privateKey, data, context)` signs `health-check/sign/v1`, a newline, the context, a newline, then the bytes; the signature is 64 bytes (r then s) in base64. `verify(publicKey, signature, data, context)` is true only for the same key, bytes and context. A context is lower case letters, digits, dots, slashes and hyphens, at most 64. A signature that is not exactly 64 bytes (63, 65, or the DER form) is false before WebCrypto sees it. ECDSA signatures are malleable (Semgrep HC73-2): from one valid signature anyone can make another valid one for the same bytes, and signing the same bytes twice gives two different signatures. Never use a signature as an identifier, a map key or a de-duplication key; use the signed bytes (or their hash). No code here keys on a signature.
- **Wrapping**: `wrapTo(publicJwk, bytes, context)` uses a fresh ephemeral P-256 pair, ECDH to 256 bits, HKDF-SHA256 with an empty salt to an AES-GCM 256 key, and a random 12-byte IV. The empty salt is fine here: every wrap has its own fresh ephemeral key, so the ECDH secret is never used twice, and RFC 5869 allows HKDF without a salt; the info binds the context and both keys. Two wraps of the same bytes to the same key differ in `epk`, `iv` and `ct` (tested). The HKDF info and the AES-GCM additional data are the same text: `health-check/wrap/v1`, the context, the recipient's fingerprint and the ephemeral key's fingerprint, one per line. The result is plain JSON, `{ v: 1, kind: 'health-check-wrapped', alg: 'ECDH-ES-P256+HKDF-SHA256+A256GCM', context, to, epk, iv, ct }`, at most 16 KB of content. `unwrapWith(privateKey, wrapped, context)` refuses another context or any extra field (`wrap_format`), a private JWK that is not the recipient (`wrong_key`), and another key or any changed byte (`unwrap_failed`). `wrong_key` is decided before any decryption, from the recipient's fingerprint in the wrap; it says only that the wrap names another key, which anyone holding the wrap can see anyway. This is what B6 will use to hand the data key to an agent.
- **Reseal** (review HC64-4): the person's record is written once under the data key, so a data key rotation (B6) must not strand it. `resealPersonKeys(record, oldDataKey, newDataKey)` opens the record with the old data key and gives a new record with the same public halves, fingerprints and `created`, the private halves sealed under the new data key; the record given is not changed. Rotation will: open the old record, reseal it, write the result as a new file `<prefix>.person-keys.v2.json` (v3 for the next rotation, and so on), read it back and open it with the new data key, and only then start using the new data key; the old file is kept. A read then takes the highest numbered file that opens with the data key in use. The keys stay the same, so wraps made to the person and signatures they made stay valid. There is no rotation in the pages yet.
- **Storage**: `storeFiles(prefix).personKeys` is `<prefix>.person-keys.json`, written once (`GoogleStore` and `DemoStore` `readPersonKeys()`, `writePersonKeys(record)`): a second write finds the file and keeps it; two first writes at once (two tabs or devices) may make two files, and every read uses the oldest (as for the sheet pointers), so `writePersonKeys` returns the record kept, which may be another tab's. `storeFiles(prefix).devices` is `<prefix>.devices.json`, the device list, plain JSON, public keys only: `{ version: 1, kind: 'health-check-devices', devices: [{ fingerprint, publicJwk, label, added, removed? }], signature }`, replaced in place with the questions file's version check (`readDevices({ withVersion })`, `writeDevices(doc, { expect })`, code `changed`). It is one replaceable file rather than one file per device because the list is a set that only grows: `mergeDevices` keeps every device of both sides, the earlier `added` and the earlier `removed`, so two devices writing at once lose nothing the next write does not bring back, and a device is never dropped. The drive store merges, writes, reads back and tries again (at most three times).
- **This device**: `deviceKey({ store, create })` makes an ECDSA P-256 pair with `extractable: false` and keeps it in IndexedDB `health-check-device-keys`, store `keys`, record `device` (`indexedDbDeviceStore()`; `add`, so two tabs keep the first); `exportKey` on its private half is refused by the browser. A kept record that is extractable, of another curve or whose fingerprint does not match is not used. `forgetDeviceKey()` deletes it. `device.mjs` `forgetDevice()` (End session) never touches this database: the device key is the device's identity, not a sign-in. `memoryDeviceStore()` is the in-memory twin (tests, the rehearsal). `deviceLabel()` is a coarse name such as "Firefox on Linux", with no version.
- **The drive store**: `keys({ create })` reads the data key; with none it returns `{ waiting: true }` and makes nothing. Otherwise it makes the person's record when missing (written once, read back, then opened with the data key to check it), this device's key when missing, and adds this device to the list; `keys({ create: false })` only reads. No private half leaves it. `forgetThisDevice()` marks this device removed in the list, then deletes its key here; no new device key is made until the next sign-in. A key the signed list marks removed is not used again. Options: `deviceKeys` (where the device key is kept; default the browser's database, else memory) and `deviceName`.
- **The signed device list** (Semgrep HC73-1): every list the drive store writes carries `signature`, the person's ECDSA signature (`sign`, context `devices`) over `devicesBytes(list)`, the checked list without its signature as JSON (`checkDevices` gives every field in a fixed order, so the same list gives the same bytes). `signDevices(list, personPrivateKey)` signs, `trustedDevices(list, personPublicJwk)` checks. `keys()` returns `devicesTrusted`: true only when the list there verifies with the person's ECDSA public key. An unsigned or badly signed list (one from before lists were signed, or changed by anyone without the person's key) is shown with a warning on My data and decides nothing: no device key is dropped because it marks it removed, this device is not taken as listed, and its entries are not merged into the next signed list (the devices on it add themselves again at their next connection). With `create`, the next `keys()` writes a new signed list. A read-back that is not signed is treated as a lost write and tried again.
- **A removal kept until it is seen** (review HC64-3): the version check reads Drive's `modifiedTime` before writing, so a writer that read the list before a removal can still write its copy after the removal's read-back (and with no `modifiedTime` there is no check at all), dropping the removed mark. So `forgetThisDevice()` first keeps the removal pending, in this page's memory and in the device key store (`pending()` / `setPending(list)` on `indexedDbDeviceStore()`, record `pending-removal` in the same database, public keys only; and on `memoryDeviceStore()`), each `{ person, entry }` with `person` the person's ECDSA fingerprint so it only ever applies to that person's list. It writes the mark, and deletes the key here only once the read-back shows it (if the list keeps changing, it fails with `changed` and the key stays). Every later `keys()` (in this page, or a later page in this browser) reads the signed list: a pending removal it shows is let go; one it does not show is written again (with `create`) and stays pending until a later read shows it.
- **An older list put back** (review HC65-1): the signature shows who made a list, not when, so anyone able to write app data (this site's sign-in client, or Google) could put back an older signed list on which a removed device is still active, and a later write would sign it again. Two guards. (a) **A revision.** Every list carries `revision`, a whole number inside the signed bytes, one more than the highest this browser has seen on every write (`signDevices(list, personPrivateKey, revision)`, `devicesRevision(list)`, 0 for a list from before revisions). Each browser remembers the highest revision it has seen in a trusted list, per person; a signed list with a lower one is not trusted: `keys()` gives `devicesTrusted: false` and `devicesStale: true`, My data shows it with a warning, and it decides nothing and is never merged (as an unsigned list). (b) **Removals are permanent.** Each browser also remembers every device it has seen marked removed in a trusted list, per person, with the earlier removed time. Every list it writes keeps those devices removed (`withRemovals(list, removed)`), whatever the list it read says; a trusted list that shows one of them active is written again with the removal (with `create`); and a device key this browser has seen removed is never used again here, even on a list that decides nothing: a device added again comes with a new key. Both are kept in the device key store, record `seen` in `health-check-device-keys` (`seen(person)` / `noteSeen(person, { revision, removed })` on `indexedDbDeviceStore()` and `memoryDeviceStore()`), keyed by the person's ECDSA fingerprint, public facts only, and in the page's memory when the store fails. A note is never lowered (the higher revision, every removal); two tabs noting at once can lose one note, which the next read notes again. End session keeps it, as it keeps the device key. Limits: a browser that has never seen the list (a new browser, or one whose site data was cleared) has nothing to compare with, so it trusts any list the person signed; and a browser that last saw the list before a removal can be given a list from between its revision and the removal. If such a browser signs a revived device again, every browser that saw the removal puts it back the next time it connects.
- **Review HC66.** (1) **The last trusted list is kept.** The `seen` note also keeps the last trusted list itself (`list`, public keys only; `mergeSeen` keeps the one with the higher revision). When the list in Drive is stale or not signed, the next write starts from that list, checked again (its signature and its revision the one noted), rather than from nothing: an older list put back can no longer make a write drop a device or a removal. (2) **Unknown is not empty.** When the device key store's `seen()` throws (storage blocked or failing), what this browser has seen is unknown: `keys()` gives `devicesUnknown: true`, the list is not trusted for any decision, nothing is written to it (no device is added, no removal is applied), `forgetThisDevice()` refuses with code `seen_unknown`, and My data shows a warning. Limit: a browser whose storage was cleared (rather than failing) still has nothing to compare with, as before. (3) **One transaction.** `noteSeen` reads, merges and writes in one IndexedDB readwrite transaction, so two tabs noting at once both count (the memory store does it without awaiting in between). Tests: tests/review-hc66.test.mjs. The grants list (B6) uses the same code (`signedList` in drive-store.mjs) from the start.
- **Review HC67.** (1) **This page's own note.** When the device key store's `noteSeen` throws (seen() still works), what this browser has seen is kept in the page's memory, and an older list put back is still refused on that page (tested; it was only tested with `seen()` failing). (2) **A note from before HC66.** A seen note written by the HC65 code has a revision and no kept list. When the list in Drive is stale and this browser has no trusted list of its own at exactly the revision it has seen (no list, a list at a lower revision, or one whose signature fails), the list is treated as unknown: `keys()` gives `devicesStale: true` and `devicesUnknown: true` together (`grants()` gives `stale` and `unknown`), nothing is written, and a change refuses with `seen_unknown`. This lasts until a trusted list at or above that revision is read and kept (for example once a device that has the newer list writes it again); My data says so. Before, such a write started from nothing and could drop a device. Tests: tests/review-hc67.test.mjs.
- **Not done yet**: the entry log's rows are not signed. Its sheet's header is checked exactly on every read, so a signature column would make every existing entries spreadsheet fail to open; signing rows waits for B6 (with the grants list and rotation). The API to sign is here (`deviceKey().sign`, `sign`).
- App data belongs to one Google client: every site that shares this site's sign-in client (and so its app data folder, with the same `storePrefix`) sees the same person keys.

## Agent access (v0.4): agent-grants.mjs, qr.mjs

Plan item B6, phase 1, decided by the owner on 13 Dec 2026: the agent shows its session public key, the person checks its fingerprint and the browser wraps the data key to it. One key for all data for now; no rotation yet; rows are not signed yet. The agent's side is in docs/agent-access.md.

**Off by default (v0.5): `config.agentAccess`.** New grants work only on a site that sets `configure({ agentAccess: true })` (or hands `createDriveStore({ config })` a config with `agentAccess: true`); anything else, including `1`, `'true'`, an object or a missing value, is off. Off: `grantAgent()` refuses with code `agent_access_off` ("Agent access is off on this site.", `AGENT_ACCESS_OFF`) before any request, and `GoogleStore.loadDataKeyBytes()` refuses too (a second check), so the data key is never read for a grant. The grants file `<prefix>.grants.json` is created only with `agentAccess` true; it is read and revocable when off (review HC68-1): a grant given while access was on (v0.4, or before a site turned it off) still holds the person's data key, so the person must be able to see it and mark it revoked. So with access off, `grants()` looks for the file (one search) and, if there is one, reads it and lists the grants with their trust state, adding `off: true`; with none it answers `{ off: true, waiting: false, person: null, grants: [], trusted: false, stale: false, unknown: false }` and reads nothing more. `revokeGrant()` is allowed (marking revoked only protects the person); with no file it refuses with `agent_access_off`, as there is nothing to revoke. `GoogleStore.writeGrants` refuses with `agent_access_off` when access is off and there is no file, so the file is never made (`readGrants` and the new `grantsExist()` are allowed). `drive-store.mjs` loads `agent-grants.mjs` only by a dynamic import, and only when access is on or the file exists. `site/js/api.mjs` re-exports neither `agent-grants.mjs` nor `qr.mjs`: it offers `loadAgentGrants()` and `loadQr()`, plain dynamic imports with no preload marker, so `tools/stamp-assets.mjs` preloads them on no page and a site with agent access off never fetches them for the page itself. The visit's My data shows "Agent access is off on this site." with no way to give access; if the person's grants file lists agents, they are shown under it, each with Mark revoked. From v0.6 the rehearsal and examples follow the site too (cl-1.health.conductor: a demo should not show a feature the live site does not offer): they show the flow only when `agentAccess` is true or `agentAccessDemo` is true; then they hand their own in-memory store `agentAccess: true`, beside the rehearsal's in-memory Google, never Drive. The shared default is false (review HC69-1); this template's own site sets `agentAccessDemo: true` in `site/js/site-settings.mjs`, which `site/js/api.mjs` applies on top of the configuration in force, and only when it is not locked (`configLocked()`, v0.6; review HC69-2). A family site replaces `site-settings.mjs` with its own settings (or `{}`) and keeps `api.mjs` as it is. Handing the data key to an AI provider waits for the owner's decision after a security review (cl-1.health.conductor, 14 Dec 2026).

```js
import { parseAgentKey, createAgentKey, grantTo, openGrant, verifyGrant } from '../api/latest/agent-grants.mjs';
import { qrEncode, qrSvgPath } from '../api/latest/qr.mjs';
const agent = await parseAgentKey(pastedText);          // { name, publicJwk, fingerprint }; JSON or "hcak1.<x>.<y>.<name>"
const { grant, text } = await drive.grantAgent(pastedText);   // wraps, signs, lists, reads back; then returns
const raw = await openGrant(text, agentPrivateJwk);     // the agent's side: the data key's 32 bytes
await drive.revokeGrant(agent.fingerprint);             // marks it revoked; the agent keeps the key
```

- **Agent key** (`parseAgentKey`): `{ v: 1, kind: 'health-check-agent-key', name, publicJwk }` as JSON, or the compact text `hcak1.<x>.<y>.<name as base64url>`. Strict: exact fields, `name` letters, digits, spaces and `. _ - ( )`, 1 to 40, no space at either end (`checkAgentName`), the key an ECDH P-256 public JWK checked by `checkJwk` (canonical `x` and `y`) and imported (on the curve), the name's base64url canonical, at most 1024 characters as given (before trim), and JSON with no key twice in any object (review HC67-4: `JSON.parse` keeps the last one, so two readers could disagree). Code `agent_key_format`. `agentKeyText`, `agentKeyJson` and `createAgentKey(name)` (a new pair, for an agent or the page's Example agent) write them.
- **Grant** (`grantTo(agentKey, dataKeyBytes, { personKeys })`): `{ v: 1, kind: 'health-check-grant', to, name, wrapped, granted, by, signature }`. `wrapped` is `wrapTo(agent key, the 32 bytes, 'data-key')` (person-keys.mjs: ECDH-ES P-256, HKDF-SHA256, AES-GCM 256, bound to the context and both fingerprints); `to` the agent key's fingerprint (and `wrapped.to`, which must agree); `by` the person's ECDSA fingerprint; `signature` the person's ECDSA signature, context `grant`, over `grantBytes(grant)` (the checked grant without its signature as JSON, fields in a fixed order). The text is the checked grant as one line of JSON (`grantText`, `readGrant`: at most 4096 characters, no key twice). `checkGrant` is strict (code `grant_format`). `verifyGrant(grant, personPublicJwk)`; `openGrant(text, agentPrivateJwk, { personPublicJwk })` gives the 32 bytes, `wrong_key` for a grant to another key, `unwrap_failed` for a changed wrap, `grant_signature` when a given person key does not verify it. A changed name or time is caught only by the signature: the wrap binds the context and the keys, not the grant's other fields.
- **Grants list**: `storeFiles(prefix).grants` is `<prefix>.grants.json`, `{ version: 1, kind: 'health-check-grants', revision, grants: [{ fingerprint, publicJwk, name, granted, revoked? }], signature }`, at most 100 grants, names and public keys only (never a wrapped key). Signed by the person's ECDSA key, context `grants`, with a revision, exactly as the device list (`checkGrants`, `grantsBytes`, `signGrants`, `trustedGrants`, `grantsRevision`, `mergeGrants`, `withRevocations`, `grantEntry`). The drive store uses the same code as for devices (`signedList`, with review HC66's fixes): read with a version, merge, sign, write with `expect`, read back, three tries; an unsigned, stale or unknown list is shown with a warning and decides nothing; the last trusted list is the base when Drive's is not trusted; revocations are permanent and noted per person in the device key store's `seen` record under `grants:<person ECDSA fingerprint>`. `GoogleStore` and `DemoStore` `readGrants({ withVersion })` and `writeGrants(doc, { expect })`.
- **Drive store** (with `config.agentAccess` true; off, see above): `grants()` -> `{ waiting, person, grants, trusted, stale, unknown }` (and `off: true` when access is off). `grantAgent(agentKeyText)`: refused with `agent_key` (not an agent key), `waiting` (no data key yet), `revoked` (that agent key was revoked: it must make a new one), `seen_unknown`; otherwise it makes the person's keys if missing, reads the data key's 32 bytes (`GoogleStore.loadDataKeyBytes()`, used for nothing else, zeroed after the wrap), makes the grant, lists the agent (signed, read back) and only then returns `{ grant, text, agent: { name, fingerprint } }`, so every grant shown is listed. If another device revokes that agent key while the grant is being made (after the check, before the write), the merged list keeps the revocation and `grantAgent` refuses with `revoked`: the grant is not returned (review HC67-3). A grant has no expiry: `granted` is when it was made, and it stays good until the data key is rotated. `revokeGrant(fingerprint)` marks it revoked (`unknown_grant` for one not on the trusted list) and returns the list. Marking revoked does not take back the key already given: only a data key rotation does, which is not built.
- **QR** (`qr.mjs`): `qrEncode(textOrBytes, { mask })` -> `{ version, size, mask, modules }`, byte mode, level M, versions 1 to 40 (the smallest that fits, at most 2331 bytes), the mask by the standard's penalty rules; `qrSvgPath(qr)` for an SVG with viewBox `-4 -4 size+8 size+8`; `qrDecodeData(modules)` reads a symbol back (format and version bits exact, Reed-Solomon syndromes zero) for the tests. Tested against ISO/IEC 18004's published values (byte capacities at M for all 40 versions, the 1-M Reed-Solomon example, the format bits for M, version bits, alignment positions) and by round trips; not yet against an independent reader, as none is available offline here. A grant (about 770 bytes) is version 22. My data draws it with the page's own SVG, nothing from another host.
- **My data, Give an agent access**: paste the key (or, where the browser has `BarcodeDetector` and a camera, scan it; otherwise paste only), check the name and the full fingerprint in groups of four, read the warning, tick, Give access; the grant as text with Copy and as a QR code. The grants list with Mark revoked (confirmed, saying the agent keeps the key). In the rehearsal, Example agent makes a fictional key in the tab and the page shows it opening its grant.

## What the API writes in your Drive

The exact list, machine-readable, is `data/storage.json` in each version from v0.5 (`/api/latest/data/storage.json`): for each file its name pattern, where it lives, its kind, whether its contents are clear or sealed, whether it holds answers, when it is made and what turns it on. A test keeps it whole: every name `storeFiles(prefix)` returns must be listed. `<prefix>` is `config.storePrefix` (default `health-check`). In live mode only (`config.mode` google, the person's own account); the rehearsal and the example write nothing anywhere.

App data (hidden; scope `drive.appdata`; only this site's sign-in can read it):

| File | Contents | Answers | Made | Turned on by |
| --- | --- | --- | --- | --- |
| `<prefix>-data-key.json` | clear: the data key that opens every encrypted cell | never | first save | the Google visit's first saved check; written once |
| `<prefix>-config.json` | clear: pointer to the answers spreadsheet | never | first save | the first saved check |
| `<prefix>-pains-config.json` | clear: pointer to the pains spreadsheet | never | first save | the first save with entries for where it hurts |
| `<prefix>.questions.json` | clear: the person's own questions and changes (wording can itself be health information) | never | on a person's action | the first change in Your questions |
| `<prefix>.person-keys.json` | public halves clear, private halves sealed (enc3) with the data key | never | first connection | the first Drive connection once a data key exists; written once |
| `<prefix>.devices.json` | clear, signed: device public keys and names | never | first connection | made with the person's keys; Forget this device changes it |
| `<prefix>.grants.json` | clear, signed: agent names and public keys, never a wrapped key | never | on a person's action | created only with `config.agentAccess` true (default false), at Give an agent access; read and revocable when off (one made while it was on is listed, with Mark revoked), never made when off |
| `<prefix>-key.json` | sealed: an older passphrase-wrapped key | never | first save | only the original check page (/check/) in Google mode; the visit only reads it and deletes it after Remove older checks |
| `<prefix>.sheet.entries.json` | clear: pointer to the change log's spreadsheet | never | first save | the first change saved to the change log |
| `<prefix>.sheet.<name>.json` | clear: pointer to a further spreadsheet | never | first save | only a site that calls `drive.sheet(name)` for a name of its own |

My Drive (files this site made; scope `drive.file`; the person sees and controls them):

| File | Contents | Answers | Made | Turned on by |
| --- | --- | --- | --- | --- |
| spreadsheet `config.spreadsheetTitle` (default "Health check responses") | response_id, saved_at, label clear; one enc2 cell per answer | encrypted (the original check page leaves non-confidential answers clear) | first save | the first saved check |
| spreadsheet `config.painTitle` (default "Health check pains") | check_id, saved_at, entry clear; area, level, kind enc2 | encrypted | first save | the first save with entries for where it hurts |
| spreadsheet "`productName` entries" (default "Health check entries") | response_id, saved_at, label clear; the rest enc3 | encrypted | first save | the first change saved to the change log |
| spreadsheet "`productName` `<name>`" or the site's title | response_id, saved_at, label clear; every answer enc3 | encrypted | first save | only a site that calls `drive.sheet(name)` |
| text file "Synthetic Health Check `<date>`.txt" | clear: the previewed report, shared as reader with one account | clear (a fictional report only) | on a person's action | `config.sharing` not false, then Share |

In this browser (never sent to this site; nothing here is sent to Google except the access token inside G17's kept sign-in, which, once unsealed in the page, goes to Google's API hosts as the bearer token of each request, as with any sign-in; the sealed entry and its key are never sent). `data/storage.json` names the file that writes each entry (`by`), and a test finds every key the code reads or writes and checks it is listed:

| Where | Contents | Made | Turned on by |
| --- | --- | --- | --- |
| IndexedDB `health-check-device-keys` | this device's key pair (private half non-extractable), pending removals, what this browser has seen of the signed lists | first connection | the Google visit; kept after End session, deleted by Forget this device |
| localStorage `g17.device.v1.<clientId>` | sealed: the sign-in (token, scopes, expiry, email) for at most the token's hour | first connection | `config.staySignedIn` true (default) on the live visit; removed at End session |
| IndexedDB `g17-tabseal` | G17's key pair that seals that entry | first connection | `config.staySignedIn` true; deleted at End session |
| localStorage `health.signed-in.v1` | a time only | first connection | each sign-in on the live visit; removed at End session or after seven idle days |

Kept by this site's own pages (site/js/, not the API), never a health value or an answer:

| Where | Contents | Made | Written by |
| --- | --- | --- | --- |
| localStorage `health.balance.v1` | the simulated credit bar's ledger: `{ spent, added }` in pence | on opening a page | js/meter.mjs, every page with the credit bar |
| sessionStorage `hc.view.<id>` | `"1"` per page or visit screen already counted in this tab (which screens were opened, nothing typed on them) | on opening a page | js/meter.mjs; gone when the tab closes |
| localStorage `health.layout.v1` | the visit's left column: `{ collapsed, width }` | on a person's action | js/visit-layout.mjs |
| localStorage `health.mapping.v1` | the Digital Me admin's mapping override: which body areas each question feeds, and how much (template configuration) | on a person's action | js/admin-mapping.mjs, on /admin/ |

## Caching on GitHub Pages

GitHub Pages sends `Cache-Control: max-age=600` for every file, and a browser caches each URL on its own.

- A version folder never changes, so a cached copy is always right, for as long as anyone keeps it. The build (`tools/stamp-assets.mjs`) leaves a released folder byte for byte: a `?v=` inside it would break its manifest's hashes.
- `latest/` and the version in progress do change. The build versions every reference to them, and every import inside them, with one id per deploy (`?v=<id>`), so a returning browser asks for new URLs all the way down the import graph and never mixes a module from the last deploy with this one. A G17 folder (`g17/vX/`) is never stamped: its URL must stay the one preloaded with integrity.
- The ten minutes is short enough that a page itself (always revalidated on reload) picks up a deploy quickly; the version stamp does the rest.

## Speed: no waterfall, no flicker

A module graph is discovered one level at a time: the browser learns of `store.mjs` only after parsing `drive-store.mjs`, and so on. The build adds a `<link rel="modulepreload">` to each page for every module its module scripts reach through static imports (same origin only; `import()` is left out unless marked `import(/* preload */ './x.mjs')`, as the visit's entry does for the visit, or `import(/* preload if imported */ '...')` in a loader such as `api.mjs`'s `loadDriveStore`, preloaded only on the pages whose code imports that loader). Each preload has the exact URL the import asks for, `?v=` included, so the module map reuses the download; files in a pinned folder carry their manifest's integrity. `script-src 'self'` already allows it. The visit also starts fetching its questions while G17 is checked, not after.

Measured with Playwright against a local copy of the built site, each response held for 60 ms (median of five loads, time from navigation to the visit's first screen):

| Page | Before | After |
|---|---|---|
| /visit/ (rehearsal) | 1,796 ms (about 30 round trips) | 879 ms (about 15) |
| /google/ | 1,570 ms (about 26) | 690 ms (about 11) |

## What needs a new version

Any change to a file in a released folder: code, data (a question's wording, the body map), notes, a library copy, even a comment or a typo. Make it in the version in progress, sync, and release when ready. Things outside `site/api/` (pages, page code in `site/js/`, styles, documentation, the tools) change freely, without a version.

A breaking change (a renamed export, a changed data format) should start a new release line (`v1/v1.0/`) rather than a new minor version; within a line, keep exports and data formats compatible.

## The extra copy of G17 under site/vendor/

site/vendor/g17/v0.9.0/ and site/vendor/g17/v0.10.0/ are not loaded by any page: each API version carries its own copy (g17/v0.9.0/ in v0.1 and v0.2, g17/v0.10.0/ in v0.3, inside the version folder). The vendor copies stay as the references the tests check every copy against (tests/g17-pin.test.mjs, tests/vendor.test.mjs), byte for byte with the G17 releases, each manifest pinned by its sha256 (v0.10.0: `3552b35884a83ef60e21099efdb73aadfa38e193fee5fc8197b5d5d584e17d22`, Site__Tool__Google__Appdata b9ef2d7). They are deployed with the site but unused (review HC50-2).

To move a version in progress to a new G17 release: copy the release folder byte for byte into site/vendor/g17/vX/ and the version's g17/vX/, check its manifest's sha256 against the one the release names, point store.mjs's import and verify-release.mjs's root and pin at it, remove the version's older copy if nothing in it imports that, add the release's hashes to tests/g17-pin.test.mjs and tests/vendor.test.mjs, then `node tools/api-release.mjs sync`.

## Staying signed in (v0.3)

With `config.staySignedIn` true (the template's default) and `createDriveStore({ staySignedIn: true })` (the live Google visit only), `GoogleStore` asks G17 v0.10.0 for `createSession({ clientId, account: 'verified', persist: 'device' })`. G17 keeps the access token, its permissions, expiry and the checked email sealed in this browser's local storage under `g17.device.v1.<clientId>`, with the key that opens it non-extractable in IndexedDB (`g17-tabseal`). It survives closing the tab and the browser, never the token's own hour: `resume()` (called by `drive.resume()` at page load) refuses an entry with under a minute left or claiming more than an hour, checks the permissions and checks the account again with Google. Anyone using the same browser profile within that hour is signed in as the person, so a site using it says so on its privacy page and tells people on a shared computer to use End session and sign out of Google. `endSession()` (End session) calls G17's `signOut()` with its revoke skipped, so the entry goes and the person's grant at Google stays; it does so even when no G17 session is open in the page yet. `device.mjs` `forgetDevice()` also removes any `g17.device.v1.` entry and deletes the key database. Tests pass `env.deviceStorage` and `env.tabKeys` in place of local storage and IndexedDB. API v0.1 and v0.2 keep G17 v0.9.0's `persist: 'tab'` (this tab's session storage).

## Imports inside a version folder

Every module specifier (import, export from, import(), and new URL(..., import.meta.url)) must be a relative path inside the version folder. tools/api-release.mjs check refuses a path that climbs out, a root-absolute path such as /js/x.mjs and a full URL (review HC50-1). It is a text check: it cannot see a specifier held in a variable, or a root path given to new Worker() or fetch(), so do not write those in a version folder (review note on f05a68f).
