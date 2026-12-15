# Health Check on GitHub Pages

**Development paused (15 Dec 2026).** This is the template, and it was an experiment; it is the most developed version of the template. The work continues on [health.sovereignweb.site](https://health.sovereignweb.site/) (SovereignWebsite/Site__Health). Everything done here, and what is left, is in [docs/HANDOVER.md](docs/HANDOVER.md).

Use fictional answers and disposable test accounts only. This is a wellbeing questionnaire for testing. It provides no medical advice. No clinician monitors it.

Start at [the homepage](https://health-check.template.sovereignweb.site/) or serve this checkout locally. The homepage is a static product page with no visit of its own and no Google script: **Sign in with Google** links to the Google visit, **Try an example** and **Explore a sample** to the example at /visit/?example=1, and its footer links to every other route, including [the designs](https://health-check.template.sovereignweb.site/designs/) (the Design lab catalogue, moved from the homepage). For a Google test, verify Drive storage and recovery first. Then use a second controlled account to test the report link and removal of reader access.

| Route | Behaviour |
| --- | --- |
| [Google visit](https://health-check.template.sovereignweb.site/google/) | Saves all 18 answers encrypted in Drive. Open your history without saving and choose which answers to share. Opening this route loads Google Identity Services. |
| [Original check](https://health-check.template.sovereignweb.site/check/) | Starts in demo mode. Choosing **My Google account** loads Google Identity Services. In Google mode it uses the same key and spreadsheet as the visit. You can open history without saving. New rows from this page encrypt four answers. |
| [Rehearsal](https://health-check.template.sovereignweb.site/visit/) | The demo that used to be the homepage: runs the five sections with real browser encryption and simulated storage, sharing and revocation. Reloading clears the answers. |
| [Storage demo](https://health-check.template.sovereignweb.site/demo/) | Shows a simulated sheet with four protected fields for synthetic users. Runs locally without Google. |
| [How it works](https://health-check.template.sovereignweb.site/how-it-works/), [Privacy](https://health-check.template.sovereignweb.site/privacy/) and [Terms](https://health-check.template.sovereignweb.site/terms/) | Explain the workflow, the readable fields, permissions and limits. |

## Inspect existing data

/google/ offers **Sign in with Google** and an example at /visit/?example=1. Sign in with Google asks once, from the button, for identity and Drive together (`openid email profile drive.appdata drive.file`); there is no second pop-up at Save. If Drive is unticked, sign-in stops with a clear message and a **Grant Drive access** button. After a sign-in, a refresh or later visit in the same browser shows **Continue as before** while local storage holds `health.signed-in.v1`, a timestamp with no email, name or token; **End session**, an account change or 7 idle days remove it. No token is requested at page load: the button signs in as usual from the click, and for one consented account Google's pop-up closes by itself. With the flag only (a first visit asks Google for nothing), the page first asks Google without a pop-up window who is signed in (G17 v0.6.0 `createIdentity().autoSignIn()`: an ID token from `google.accounts.id` with auto_select and FedCM, checked by G17; Google may show One Tap or a "Continue as" prompt on the page). If Google answers, the person is shown signed in with no Drive token; the first Drive action asks for Drive from its click, and a grant from another account than the identity's `sub` is revoked and the session ends. If Google refuses or times out, the Continue as before button stays. **End session** and an account change also turn Google's automatic sign-in off (`disableAutoSelect`). G17's opt-in `remember` (v0.7.0) is not used. Once signed in, the session panel shows the name, photo and email from Google's userinfo answer (no extra scope), held in page memory only; the page's CSP allows `https://lh3.googleusercontent.com` in `img-src` for the photo. Drive access (`drive.appdata` and `drive.file`) is part of that one sign-in consent; only after an automatic sign-in on return (identity only) does the first Drive action (**Open history**, **History**, **Advanced** or **Save**) get the token. History opens with no passphrase. Stay signed in (`config.staySignedIn`, default true; G17 v0.10.0 `persist: 'device'` with `account: 'verified'`; Dinis, 14 Dec 2026: "Keep it in local storage, I think"): after a sign-in, a reload, a new tab or a browser restart within the token's hour is signed in with no tap and no token request, and lands on the data. G17 keeps the token, its permissions, expiry and the checked email in this browser's local storage (`g17.device.v1.<clientId>`), sealed to a key pair made in this browser (ECDH P-256, private key non-extractable, IndexedDB `g17-tabseal`), for at most the token's hour, even after the browser closes: anyone using the same browser profile in that hour is signed in, which the privacy page and the sign-in screen say. At load `drive.resume()` runs before the automatic sign-in and G17 checks the account again at `openidconnect.googleapis.com` (allowed in /google/'s CSP `connect-src`). **End session** (which also deletes the key pair, and revokes nothing at Google) or sign-out removes it. The check page, the rehearsal and the example never keep it. No other token, and no key, answer or account detail, is kept in browser storage: signing in and **End session** delete any key or marker an earlier version ("Remember me") left in IndexedDB or local storage. On /google/ and /visit/ the left column can be collapsed and resized; local storage keeps only those two layout preferences (`health.layout.v1`: collapsed, width). **Advanced** shows the original Sheet cells, including ciphertext, without saving. Earlier rows can contain 14 readable answers. Only inspect fictional data in a private setting.

Unlock history to compare a stored row with locally generated JSON or CSV. These previews are exports, not extra Drive files. The inspector lists the app data filenames and key presence only. It never renders the key file or asks for wider Drive access. Activity covers this tab only. End the session to clear it.

## Run locally

From the repository root, run the offline tests with Node 24, then serve the static files.

```sh
node --test tests/*.test.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open [the local rehearsal](http://127.0.0.1:8000/visit/). This route needs no account, OAuth client or package installation. Try **Fill with sample answers**, save, choose one answer for a report, confirm the fictional reader, inspect the simulated reader’s view and remove access.

The Pages workflow builds from `site/` on `dev`. Run `bash tools/check.sh` for build, preview, quality, HTML and accessibility checks in addition to the offline tests. The keeper reviews the change before the signed squash to `dev`.

## Google Drive access

The deployed site uses the existing public web client from the API's `config.js` (`site/api/v0/v0.2/config.js`, served to the site as `site/api/latest/config.js`). Open the Google visit and sign in. There is no client configuration step for the tester. The original check starts in demo mode. Choose **My Google account** there to use the same Drive history.

The authorised JavaScript origin is **`https://health-check.template.sovereignweb.site`**. The `sovereign-web-platform` project (`374618197906`) uses Drive and Sheets. The storage consent screen shows “Sovereign Web Platform”. Sign-in requests `openid email profile`. The same one sign-in consent also requests `drive.appdata` and `drive.file`. Both Google routes allow the sign-in script at `https://accounts.google.com/gsi/client` through their Content Security Policies. The rehearsal and storage demo make no Google calls.

If sign-in fails, check the registered origin, enabled APIs, project audience and browser pop-up permissions. Keep the default demo setting for the original check. Never put a client secret, token or passphrase in site configuration.

## How data moves

- Both Google paths use `GoogleStore` in the API's `store.mjs` (see "The API" below) and the pinned [G17 v0.10.0 release](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/tree/b9ef2d78cb45bb3e2779c1a3590da8fb902e5175/site/api/v0/v0.10/v0.10.0) under `site/vendor/g17/`, of which each API version holds its own byte copy (`g17/v0.9.0/` in v0.1 and v0.2, `g17/v0.10.0/` in v0.3). Keep the release byte-identical. Tests check the manifest. The visit loader checks the manifest pin and verifies each release file with SHA-384 before importing the application.
- The original check uses incremental consent with `include_granted_scopes: false`. The site checks the account after Drive consent, refuses unexpected scopes and restricts storage API calls to `www.googleapis.com` and `sheets.googleapis.com`. Tokens stay in page memory.
- The visit has no passphrase (Dinis, 13 Dec 2026). The account’s Drive app data holds the visit's data key in `health-check-data-key.json` (the raw AES-GCM key, imported non-extractable and kept in page memory only) and the sheet reference in `health-check-config.json`. So Google itself, and any sign-in of this site with Drive app data access, can read the answers, as it can read the readable columns. Encryption still protects them if the sheet alone leaks or is shared, from people who can only view the sheet, and from other apps (app data belongs to this OAuth client). Deleting the data key makes encrypted values unreadable.
- Accounts with an older passphrase-wrapped key in `health-check-key.json` see **Unlock older checks with your passphrase** once. The visit unwraps it, checks it opens every saved row, writes the same key as the data key, reads it back and checks it is the same key, and only then deletes the wrapped key. The original check keeps the passphrase-wrapped key for accounts that have not migrated, and refuses to add one beside a data key.
- Both pages use the same `enc2:` format from the API's `crypto.mjs`. An account-bound wrapping key uses PBKDF2-SHA256 with 600,000 iterations at creation. Each AES-GCM ciphertext is tied to a spreadsheet, response and question. The original check encrypts alcohol, smoking, stress and mood. The visit encrypts all 18 answers. Each row keeps its original protection, including 14 readable values in rows saved through the original check. Titles, headings, row and response IDs, timestamps and labels stay readable. Downloads contain readable answers.
- After explicit selection, preview and confirmation, the app grants one named test reader access to a separate **readable** text file containing the selected answers. Its last line, "Open in Digital Me", links to /doctor/ with the same answers, and (unless the patient unticks them on the review screen) the same questions from up to four earlier checks and where it hurts, encoded after # (not sent to any server); the review screen lists what the link carries in plain words. The spreadsheet stays private. The Drive notification is suppressed. Revoking access cannot recall copies. A versioned SGit vault in Drive with a wrapped key in app data is the future H20 design. This implementation uses Sheets.

## Test Drive and recovery

1. In a clean browser profile, sign in to the Google visit as test account A. Once, untick Drive access in the sign-in consent and confirm no files appeared and the page offers **Grant Drive access**. Sign in again with Drive ticked and save a fictional check. No passphrase is asked for.
2. In a second clean profile, sign in as A and open history: all 18 values and types come back without a passphrase and without adding a row. Switching accounts during consent must stop file access.
3. With another disposable account, save a fictional response through **My Google account** on the original check with a private test passphrase. Open the same account’s visit history: it offers **Unlock older checks with your passphrase**. Unlock once, then check that `health-check-key.json` is gone from app data, `health-check-data-key.json` is there, and a new session opens history with no passphrase. Save another fictional response through the visit. Check both rows and the respective four and 18 encrypted cells. Verify that account B cannot see A’s private history.

## Test sharing with one reader

1. Use a second controlled account B as the test reader. Check Workspace sharing policy before choosing an external address. As A, select a subset of answers, inspect the exact preview, verify B’s address and grant read access. The app suppresses Drive’s automatic notification.
2. Copy the report link and give it to B yourself. Open it in B’s browser profile. Check that B can read only the selected answers in the separate report and cannot access the spreadsheet or private history.
3. Revoke B’s reader access and verify the link no longer opens for B. If the tab closed, manage the report in Drive. Delete test reports, sheets, app data and downloads from the dedicated test accounts and remove the app’s Google permissions after testing.

Use one writing tab at a time. If saving is interrupted, reopen history before retrying. An interruption after sheet creation can leave an empty sheet. If sharing is unconfirmed, check the report’s Drive permissions before retrying.

Record the deployed revision, browser versions, step outcomes, answer and row counts, and cleanup status. Keep addresses, answers, identifiers, phrases, screenshots of accounts and credentials out of the evidence.

## The agents at work (/admin/agents/)

`site/admin/agents/index.html` and `site/data/agents.json` are built by `tools/agents-status.mjs` from public sources only: each agent's `agent.json` and last commit in its home repository, the cells' pull requests, the code reviews and the security attestations (`tools/agents-sources.json` lists them). The page is plain HTML with no script, so it works without JavaScript; the browser never calls GitHub or Claude.

```
node tools/agents-status.mjs                 # clones the sources shallow, then writes both files
node tools/agents-status.mjs --cache DIR     # reuse clones between hourly runs
```

Where GitHub's API is not reachable it reads pull requests from git refs alone (no titles). Tests: `node --test tests/agents-status.test.mjs`.


## Test pricing and Sheets

The local meter adapts the [SG Meter flat page model](https://newsroom.sgit.ai/meter/index.html) without reading profiles or remote scripts. Every page costs 10p (Dinis, 13 Dec 2026: "all pages, including the home page should cost 10p"); edit tariff.page in site/js/meter.mjs, in pence. Opening credit is 500p. Each page, and each screen of the rehearsal and the Google visit, counts once per tab; revisiting is free. The **Credit** chip, marked *Simulated*, is on every page, the homepage, /google/, the designs page, the Design lab, the policy and admin pages included; each page loads it from its own origin (`script-src 'self'`). The one exception is /admin/agents/, which has no script and no `script-src`, so nothing in the public text it shows can run. Simulated top-ups add 500p. The counter is browser-local, editable and shared by accounts on that browser. Do not treat it as a receivable or accept real payments from it. Production collection needs the Health check merchant configuration and payment confirmation.

Only **Format Google Sheet** under Advanced formats the sheet; saving never does. It revalidates the data tab and applies a formatting-only Sheets batch. This replaces header notes, colours, sizes and alignments. It does not put decrypted values in Google Sheets. Check existing and new sheets with disposable accounts on the registered origin. Confirm account changes, blocked pop-ups, forgotten devices, revocation and browser restarts before rollout.

## The API

The reusable code (the Drive store, encryption, pains, body scores, the questions, the doctor link, the rehearsal and G17) is published at `/api/` for this site and other health sites, one folder per version: `site/api/v0/v0.1/` (released and frozen, with `manifest.json`), `site/api/v0/v0.2/` (in progress) and `site/api/latest/` (a byte copy of the newest version, which this site's pages import). Edit the version in progress, then run `node tools/api-release.mjs sync`; `tools/check.sh` fails if a released file changed or `latest/` differs. The layout, the commands and how another site pins a version: [docs/api-guide.md](docs/api-guide.md).
