# v0.7: in progress

Started 2026-12-14 as a byte copy of v0.6. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.6 for code that must not change.

## What changed so far

- G17 v0.11.0 in place of v0.10.0 (Site__Tool__Google__Appdata 9a022cd, site/api/v0/v0.11/v0.11.0/), byte for byte in `g17/v0.11.0/`; `g17/v0.10.0/` removed from this version (v0.3 to v0.6 keep it). Only `token.mjs` and `index.mjs` differ from v0.10.0. `store.mjs` imports it and `verify-release.mjs` pins its manifest (sha256 `c029d0f1f454f5e01cc9587c67624791a80a8caa2195e43f5d05532b7693d777`).
- Review HC72-1 fixed: G17 v0.11.0 removes the kept sign-in on a failure path only while it is still the entry that session read or wrote, so the late failure of a timed-out resume no longer clears a newer sign-in.
- Abortable resume: `resumeWithin` makes an `AbortController` per call, passes `{ signal }` to `resumeFn` and aborts it when the time runs out (a `resumeFn` that ignores it behaves as in v0.6; `onLate` stays). `drive.resume({ signal })` and `store.resume({ signal })` pass it to G17's `resume({ signal })`: once aborted they resolve `null` at once, remove nothing and leave the store free for the next step.
- `data/storage.json`: the G17 entries name `g17/v0.11.0/`.
- G17 v0.11.0's `loadGis()` change (waiting on an existing Google sign-in script tag) does not reach the site: the site loads that script with its own `gis.mjs`, unchanged, and never calls G17's `loadGis()`.
- Outside the API, with this version: the visit calls `resumeWithin(opts => drive.resume(opts), ...)` and reuses the same store after a time-out once its aborted resume has settled (within a second; otherwise a new store, as before). End session also clears the visit timeline (`health.timeline.v1`, review HC88-1) and keeps its off switch (`health.timeline.off`).
