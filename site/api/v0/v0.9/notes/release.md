# v0.9, after v0.8

Released 2026-12-15. Every file's bytes, sha256 and SRI hash are in ../manifest.json. This folder never changes: a fix is a new version.

## What changed


- One scale from 0 to 10 per body area (plan item B18, Dinis, 14 and 15 Dec 2026: "0 to 1 and 2 is weakness, 3, 4, 5, 6 is stiffness, 7, 8, 9, 10 is pain"). Each area has one rating, a whole number from 0 to 10, read as a spectrum; its band is never chosen and never stored on its own: `bandFor(level)` (body-score.mjs, pure) gives `'weak'` (0 to 2), `'stiff'` (3 to 6) or `'pain'` (7 to 10), `bandWord(level)` its word, `BANDS` the three. The codes are the older kinds' codes, so the stored formats keep their columns.
- An area may use only part of the scale: body-map.json gives it `"range": [min, max]` (the head and the organs `[7, 10]`, pain only; the neck and the back `[3, 10]`; every other area the whole scale, by having no `range`). These follow the older per-area `kinds` (R8-08, R10-07), which the map no longer has: each range is the span of the bands its kinds named (an arm, pain and weakness then, now the whole scale). `rangeFor`, `levelsFor`, `levelAllowed`. `kindsFor(map, area)` stays, worked out from the range.
- New writes use the single value: the pains sheet (pain-store.mjs `cleanPains`, `savePains({ ranges })`, in place of `kinds`) writes one row per area, its `kind` cell the band of the level, and refuses a level outside the area's range; the change log (entry-log.mjs `validateEntry`) sets a rating's `symptom` to the band of its value (a cleared one: of the value before) whatever is given, and refuses a value outside the range, except for an `undo`, which may put back an older value only when a real earlier entry of the log for that area had it, or is the entry it undoes (review HC76-3); the doctor link (doctor-link.mjs `fitPayload`) sends one `[area, level, band]` per area.
- Older ratings stay readable and fold to one per area (Dinis, 15 Dec 2026: "Don't worry about the older stiffness. You can just pick one of them, and actually we don't mind if we lose that data for now"): `foldPains` keeps an area's highest level among its ratings at that moment, whatever their kinds, the last given on equal levels, with its number as it was, and the band of that number as its kind (a stiffness of 8 with a pain of 0 reads as 8, pain). Used by `listPains`, `savePains`'s result, `fromCheck`, `timeline`, `validatePayload` / `decodePayload` and `scores`. Nothing is written back; the other rows stay in the sheet. In the change log an area has one key (`entryKey`: `pain:<area>`): its newest rating is its value, whatever an older row's symptom, and among older rows one check saved at the same moment the highest level wins (the last given on equal levels, as in `foldPains`). A row read back is checked as it was saved (a known area, a known symptom, levels 0 to 10), not against today's range.
- The doctor view and the link's words name each rating with its band: "Lower back 8 of 10 (pain)" (`ratingWords`).
- Frozen v0.8 reading data v0.9 wrote (tested against the frozen modules in tests/one-scale.test.mjs): nothing is corrupted, since every format keeps its columns and v0.8 only reads. v0.8 opens every pains row and every doctor link v0.9 writes, reading a rating of 4 as stiffness 4 and of 9 as pain 9. Its change log reads v0.9's entries, except a rating whose band v0.8's map did not allow for that area (the arms took pain and weakness only, so an arm rated 3 to 6 now): that row is left out and listed in `skipped`, as any row it cannot check. v0.8 keys a rating by area and kind, so where the person's newest rating moved to another band it also shows their last rating in the earlier band (pain 8 from before beside stiffness 4 now); v0.9 shows the 4 only.
- data/storage.json describes the pains and entries cells as above.
- Reviewed by cl-1.google.dev gen 6 and gen 7 (HC76, HC77 closed); attested by cl-1.security.semgrep, 8799e31..67a8814.

## Files

- changed: `body-score.mjs`
- changed: `data/body-map.json`
- changed: `data/storage.json`
- changed: `doctor-link.mjs`
- changed: `drive-store.mjs`
- changed: `entry-log.mjs`
- changed: `pain-store.mjs`
