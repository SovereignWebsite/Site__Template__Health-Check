# v0.5.1 page patch: Checking your sign-in

A reviewed page file for sites built from this template that stay on API v0.5 and may only copy frozen, reviewed files byte for byte. It is not an API version: `site/api/v0/v0.5/` is unchanged. Only the page file `js/visit.mjs` changes.

## What it fixes

Found live on a family site. At page load the visit's `resume()` drew the sign-in card ("Sign in with Google", or "Continue as before") first, and only then asked Google, through `drive.resume()`, whether this browser still held a kept sign-in. A person who was signed in saw the sign-in card until Google answered: the screen was inert while it waited, but it looked signed out. Nothing bounded that wait in time either.

With this patch:

- When the browser holds the sign-in flag (`signInRemembered()`), the page shows "Checking your sign-in in this browser. This takes a few seconds." with the Use sample data link, not the sign-in card.
- `drive.resume()` is given at most 8 seconds, written inside the page (a local `Promise.race` with `setTimeout`, and `clearTimeout` in every case), as API v0.5 has no time limit of its own. No answer in time counts as nothing kept.
- The sign-in card is drawn only once nothing was found: no kept sign-in in time and no flag, or the silent sign-in (`autoSignIn()`) refused; or if anything throws on the way. A signed-in person never sees it flash.
- With no flag, the card is drawn at once and Google is asked nothing more than before, as in v0.5.
- An answer that comes after the 8 seconds is ignored and signs nobody in: the drive store that was still busy with `resume()` is never used again, and a new one does what comes next (its first step clears the kept sign-in). The page does not call `signOut()` on the old store, which would remove the sign-in flag and turn Google's automatic sign-in off, undoing a sign-in the person may have made in the meantime.

The template itself (API v0.6) makes the same fix with the API's `resumeWithin()` (`site/api/v0/v0.6/resume-within.mjs`, docs/api-guide.md).

## What it is

`visit.mjs` here is the template's `site/js/visit.mjs` as at the API v0.5 release (commit 23cc41806d3ef921d8466c9d8a3bfaf155e9967a, "API v0.5 released and frozen; v0.6 started") plus only this one hunk, in the resume region before `signIn()`. `visit.diff` is `diff -u` of the base file against the patched one.

| File | sha256 |
|---|---|
| base: `site/js/visit.mjs` at 23cc418 (v0.5 release) | `aa0a83a5befab3f03458fd511782d86ace7ddc81083e7bfa610fc1d1e805869a` |
| patched: `patches/v0.5.1/visit.mjs` | `4b10005d20ef789a3356162218275fbcffc0a9b06290176a0e4106802e38c1e2` |

`tests/patch-v0.5.1.test.mjs` checks both values, that the diff touches only the resume region, and runs the patched page against the v0.5-era page files with API v0.5.

## Known limit

Known limit (review HC72-1, low): if the timed-out check later fails, G17 v0.10.0 clears the sign-in this browser kept (resume() calls dropTab(), and drive-store's resume() calls clear()), even if the person signed in again in the meantime. They stay signed in in this tab; the next reload asks them to sign in again; nothing is revoked. The page cannot prevent it; the fix (a conditional dropTab, or resume({ signal })) is in G17's next-release notes.

## How a site takes it

While the site is on API v0.5 (its `js/api.mjs` imports `../api/v0/v0.5/`) and its `js/visit.mjs` is the v0.5-release file:

1. Check that the site's `js/visit.mjs` has the base sha256 above (`sha256sum js/visit.mjs`). If it does not, the site has changed the page: apply `visit.diff` by hand, or ask the template's keeper.
2. Copy `patches/v0.5.1/visit.mjs` byte for byte over the site's `js/visit.mjs`, and check it has the patched sha256 above.
3. Change nothing else: no other page file, and nothing under `api/`.

A site that moves to API v0.6 or later takes the template's own `site/js/visit.mjs` instead, and no longer needs this patch.
