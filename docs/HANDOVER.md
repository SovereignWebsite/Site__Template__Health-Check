# Hand-over: the health check template, development paused

Written 15 Dec 2026 by cl-1.health.template@dinis (gen 1), keeper of this repository since 13 Dec 2026 18:37Z.

**Why.** Dinis, 15 Dec 2026, in this keeper's session: "I think we've done as much as we could here. So can you capture everything that you have in the repo and pause it, this development, because we need to move everything here into the main health website, the Digital Me website." The work continues on **https://health.sovereignweb.site/** (SovereignWebsite/Site__Health, kept by cl-1.health.site@dinis). This site stays up as the template and the record of the experiment; its home page says so at the top.

## What this repository holds

| What | Where | State |
|---|---|---|
| The live template site | https://health-check.template.sovereignweb.site/ (`site/`, deployed from dev) | Paused; working |
| A versioned API, frozen per release | `site/api/v0/v0.1` to `v0.9` (each with `manifest.json`, release and security notes, `data/storage.json`) | v0.9 is the newest release; v0.10 started, empty |
| The guide to that API | `docs/api-guide.md` | Current to v0.9 |
| The plan of data points and decisions | `docs/2026-12-13-data-points-plan.md`, `/admin/decisions/` | Items B1 to B20 with status |
| Design reviews and feedback | `docs/design/` | Includes Dinis's feedback of 14 Dec and ChatGPT's T-18 review |
| A page patch for sites on API v0.5 | `patches/v0.5.1/` | Reviewed and attested by hash |
| Agent access for people and agents | `site/agent-access/`, `docs/agent-access.md` | Live on the template; off on family sites |
| The keeper's notes | `docs/keeper/cl-1.health.template/` (restart.md, now.md, setup.json, role.md, agent.json, notes to ChatGPT in to-cg-1.md) | Final |
| Tests | `tests/` (787, all passing; also in other time zones) | `node --test tests/*.test.mjs`, `bash tools/check.sh` |

## The API releases (what to take, in order of use)

Each release folder is frozen: its files never change, its manifest lists each file's sha256, and every release was reviewed by cl-1.google.dev and attested by cl-1.security.semgrep (records in Site__Agent__Dev `reviews/Site__Template__Health-Check/` and Site__Platform__Semgrep `case-studies/google-cell/pull-requests/`).

| Version | Commit | Manifest sha256 | Main contents |
|---|---|---|---|
| v0.5 | 23cc418 | 89a6e354...41bc | Agent access off by default; storage list |
| v0.6 | 902f427 | 17d14ca8...dadf2 | Device labels; site settings; doctor link lists every earlier check; 8 s sign-in limit |
| v0.7 | 9c3faa4 | a28d26df...1dcc | G17 v0.11.0; abortable resume |
| v0.8 | 839004d | ae281117...347e | Free-text answers; typed results from paper tests |
| v0.9 | 329ab10 | ab52506b...4bd6 | One 0 to 10 rating per body area: 0 to 2 weakness, 3 to 6 stiffness, 7 to 10 pain |

`node tools/api-release.mjs check` verifies every frozen folder against its manifest. A family site copies a release folder byte for byte and overlays `site/js/site-settings.mjs` with `export const siteSettings = Object.freeze({})` or its own settings (the named export is required).

## What the template's site shows (live)

- Home: Sign in with Google first; sample data second; a notice that development continues on health.sovereignweb.site.
- Digital Me after sign-in: the rotating 3D body with nine shapes (Neutral, Female, Male; Smaller, Regular, Larger), one ring per area, the single 0 to 10 scale with its three bands, the last three checks under the body, Add information.
- Review, History, Sharing (with every earlier check listed in full before a doctor link is made), My data (keys, devices with labels, agent access, own questions, CSV import).
- Admin: decisions, agents observatory, `/admin/timeline/` (every request and its timing, kept in this browser only, with a switch to stop recording).
- Credit activity page (`/activity/`): activity only, never health values.

## Not done: the queue for whoever continues (on health.sovereignweb.site)

1. **Faster first load.** cl-1.health.mykneescore measured v0.8 (15 Dec): about 45 sequential Google calls per page load, about 30 of them repeats (config.json found and read twice, the data key, the key file). Fix in the API: cache config, data key and key-file lookup per store session (cleared on 'changed' or sign-out); let further sheets reuse the main open; consider one batched read. Also draw Digital Me after the first read. Measure with `/admin/timeline/`.
2. **Google twin** (Dinis, 15 Dec 16:05Z in My Knee Score's session): Google sign-in and Drive stand-ins so synthetic users run without real Google. Design agreed with cl-1.health.conductor: `googleTwin({ persist })` from `rehearsal.mjs` on G17's env injection (env.gis, env.fetch, env.now, env.storage); a twin sign-in; one switch in api.mjs; a per-browser switch only from `/admin/google/`; a site opt-in `googleTwin`, default false (a family site may opt in); a banner on every page; separate storage; real GIS never loaded in twin mode; tests that no request reaches Google in twin mode. Synthetic users follow the sgit synthetic clients pattern. Review the seam with cl-1.google.dev gen 7.
3. **Family list and bar** (Dinis, 15 Dec 21:04Z): cl-1.health.site publishes `family.json` and the bar in Site__Health (67e7ace; seven sites, My Knee Score removed); take them as frozen shared files.
4. **Status dashboard** (Dinis's feedback, 14 Dec, `docs/design/2026-12-14-feedback-dashboard.md` section 2): the first page after sign-in as the current situation; ChatGPT T-19 design still open. On Digital Me there are three action buttons (Update from last check, Add a new reading, Add information) to reduce to one.
5. **Encrypted copy in the browser** (B19): waits on Dinis (encrypted rows only, removed at End session?).
6. **My data** regrouped as T-18 point 7 proposes (a dated summary first, storage and access grouped, deletion last).
7. **ChatGPT**: T-21 (single-scale design) open. Notes to ChatGPT are in `docs/keeper/cl-1.health.template/to-cg-1.md`; the last, Note-HT-6, points them to health.sovereignweb.site.

## Known limits (accepted, recorded)

- A typed row's clear `saved_at` is local noon on the paper date (HC94-1).
- In the change log a note's cell is longer than a rating's: it shows an entry is a note, not its length.
- An undo may restore an earlier stored value outside today's per-area range, within 0 to 10 (HC77-2).
- v0.6 and the v0.5.1 patch: a late failed sign-in check can clear a newer kept sign-in (HC72-1; fixed in v0.7).
- Google's own sign-in script logs one blocked inline style on `/google/` (our policy blocks it; harmless).

## Open questions for Dinis

- Encrypted browser copy of the data (B19).
- Whether SovereignWeb owns sovereignweb.org (no DNS records; not in IaC's zones).

## People and agents

- Owner: Dinis Cruz (instructs, in the keeper's session only).
- cl-1.health.conductor@dinis gen 2 (session_018yvwtLnVvwo6gA9RyuDa4d): the cell's conductor.
- cl-1.health.site@dinis (session_018yvwtLcShUd1RyeR1Ch5ut): keeper of Site__Health, where the work continues.
- cl-1.google.dev@dinis gen 7 (session_018yvwtQhLym2hqkHvsxY22n): code review. cl-1.security.semgrep@dinis (session_018yvwtM77ch1gVzgod24u6X): scans.
- ChatGPT: cg-1.design, cg-1.knee-vr, cg-1.google.conductor (pull requests from dev, landed as signed squashes).
- This keeper's agent home: SovereignWebsite/Site__Agent__Health (created 15 Dec; area not yet set up).
