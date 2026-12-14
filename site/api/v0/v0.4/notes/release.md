# v0.4: in progress

Started 2026-12-14 as a byte copy of v0.3. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.3 for code that must not change.

## What changed

- `entry-log.mjs`: `timeline(entries, checks, { pains, since, minuteMs })` and `FOLD_SOURCES`. The saved checks and the entry log as one series for charts, one point per change: a check and its own `check` entries are one point, and a value given in this session (or within a minute) and then saved in a check with the same value is folded into that check, so it is drawn once. Only charts fold; the change log still lists every entry. See docs/api-guide.md, "Every change as an entry".
- `measures.mjs` and `data/measures.json` (plan item B7): a fixed catalogue of measures (weight, resting heart rate, sleep, steps) with label, unit, range and step.
- `entry-log.mjs`: a new entry kind, `measure`, with `observedAt` (the date the reading was taken; `savedAt` stays when it was recorded), checked strictly by `validateEntry` and `checkStoredEntry`. Every entry now has `observedAt` (its `savedAt`, except a measure's). `latest()` and `timeline()` order by `observedAt`; `latest()` adds `measures`, each timeline point adds `measures`. `recordMany(list)`, all or none. `MAX_APPEND`: an append takes at most 500 rows, a longer queue goes in several. `entryKey` and `observedAt(entry)` exported. The entries sheet keeps its columns: a measure's value cell holds `{ value, observedAt }`, and rows written before read with `observedAt = saved_at`.
- `import-csv.mjs`: `planImport(text, options)`, `parseCsv`, `guessMeasure`: a pure CSV reader for the import (date formats, units, ambiguous dates refused until chosen, skipped rows with reasons, a 5000 row cap, de-duplication against the log). Nothing is evaluated.
- Review HC61: `import-csv.mjs` reads a number cell without a backtracking pattern (a 200 000 character cell parses in milliseconds; before, 30 000 characters took over a second), refuses a number cell longer than `MAX_NUMBER_CHARS` (32) and ignores a date cell longer than `MAX_DATE_CHARS` (40), and stops with an error naming the line when a quote is never closed. `entry-log.mjs`: `MAX_RECORD` (5000, the most one `recordMany()` takes); when carrying entries to a spreadsheet set up again fails part way, the carried entries not sent are queued for the next flush or Retry.

Everything else in v0.3's interfaces is unchanged. See docs/api-guide.md, "Every change as an entry" and "Measurements and import".
