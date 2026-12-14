# v0.4: in progress

Started 2026-12-14 as a byte copy of v0.3. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.3 for code that must not change.

## What changed

- `entry-log.mjs`: `timeline(entries, checks, { pains, since, minuteMs })` and `FOLD_SOURCES`. The saved checks and the entry log as one series for charts, one point per change: a check and its own `check` entries are one point, and a value given in this session (or within a minute) and then saved in a check with the same value is folded into that check, so it is drawn once. Only charts fold; the change log still lists every entry. See docs/api-guide.md, "Every change as an entry". Nothing else in v0.3's interfaces changed.
