# Site__Template__Health-Check

health-check.template.sovereignweb.site: a template for a **sovereign health check**, a short, general wellbeing check whose answers stay in the person's own Google account. A real customer's site is made from a copy once the owner agrees.

A template, not medical advice. Please enter test data only. Your data stays in your own Google account.

## The principle

All of a person's data is stored only in their own Google account: a spreadsheet in their Drive, plus the Drive app data folder. We hold nothing. Sharing with a doctor comes later.

## Status

- **Demo mode works now.** Everything runs in the page: an in-memory twin of the spreadsheet and of the app data folder, which lives only for the life of the page. No browser storage, no cookies, no tracking, no Google calls.
- **Google mode is available on the check page.** The page starts in demo mode; the person chooses "My Google account (your own Drive and Sheets)", reads what will be stored where, and signs in. Google's sign-in script (`https://accounts.google.com/gsi/client`) is added to the page only at that moment. `site/js/config.js` holds the site's own public OAuth client ID (a Web client in the sovereign-web-platform Google Cloud project; the consent screen shows "Sovereign Web Platform") and `mode: "demo"`.
- **GoogleStore runs on G17 v0.1.1**, the Google cell's library from [Site__Tool__Google__Appdata](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata) (`site/api/v0/v0.1/v0.1.1/`, commit 1692308), vendored byte for byte in `site/vendor/g17/v0.1.1/` and checked against its `manifest.json` by `tests/vendor.test.mjs`. Never edit those files; move to a new version by copying a new folder. G17 gives the token model (sign-in asks for `openid email profile` only; `drive.appdata` and `drive.file` are asked for with identity on the first save, nothing revoked; `include_granted_scopes: false`; a token with more than was asked is refused; tokens in memory only, sent only to `www.googleapis.com` and `sheets.googleapis.com`), the app data folder and Sheets. The site keeps its own, stricter parts: confidential answers are encrypted by `site/js/crypto.mjs` (bound to spreadsheet, response and question, under a passphrase-wrapped key bound to the account; G17's own encrypted columns are not used), every token address also passes `assertApiUrl` (no port, no user info), a token with a scope beyond the five is revoked as well as refused, and a Drive grant from another account than the one signed in stops the save. It has been tested against a stand-in for Google, not yet end to end with a real account.
- The check page's Content-Security-Policy allows exactly `script-src 'self' https://accounts.google.com/gsi/client`, `connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://oauth2.googleapis.com https://accounts.google.com/gsi/` and `frame-src https://accounts.google.com/gsi/`, with `style-src 'self'` (no `'unsafe-inline'`: the token model opens Google's own pop-up window and draws nothing in this page. Tested in Chromium: the GIS script tries to add a style element for its sign-in button, which this site does not use; the policy blocks it and sign-in still opens Google's pop-up).
- The summary is for reflection, not advice: counts, averages, and answers outside the ranges the form itself calls typical. No diagnosis, no clinical thresholds.

## Clone and run

```
git clone https://github.com/SovereignWebsite/Site__Template__Health-Check.git
cd Site__Template__Health-Check/site
python3 -m http.server 8000
```

Then open http://localhost:8000/. Links between the new pages are relative, so the site works at a project path (as on GitHub Pages) and at the root.

## Tests

Node 22, no dependencies, no network, no browser:

```
node --test tests/*.test.mjs
```

(Node 22 does not take a bare directory such as `tests/`; give the glob, or run `node --test` with no argument.)

They check the questions against the schema rules, the synthetic generator, the crypto round trip, the demo store, the vendored G17 files against their manifest (size, sha256, sha384), the Google store on G17 against a stand-in for Google Identity Services and the Drive and Sheets APIs (incremental scopes, no revoke on grant, scope refusal, the account check, the host allow-list, a sheet round trip with confidential cells encrypted, the key saved wrapped to `appDataFolder` only), that the client ID is the public one and no client secret is in the repository, the passphrase length and key derivation bounds, that a moved encrypted cell fails to open, that `site/js` uses no browser storage, cookies, eval or remote scripts, that every page carries the notice and the Content-Security-Policy without `'unsafe-inline'`, and that no page has inline styles or root-absolute links. Before a push, `bash tools/check.sh` runs every check the deploy runs.

## Layout

```
site/
  index.html               what this is, the principle, three steps, links
  check/index.html         the questionnaire: fill with a synthetic user, save, summary, history, export
  demo/index.html          five synthetic people, the twin sheet, the twin app data, a decrypted column
  how-it-works/index.html  the architecture, and how to run it locally
  privacy/index.html       we store nothing; what the Google scopes allow
  terms/index.html         a template, not medical advice
  assets/health.css        shared styles (light and dark)
  data/questions.json      18 synthetic, general wellbeing questions
  data/questions.schema.json
  js/config.js             mode (demo) and the public OAuth client ID
  js/questionnaire.mjs     render the form, validate, collect answers
  js/store.mjs             DemoStore (in-memory twin) and GoogleStore (on G17)
  js/gis.mjs               adds Google's sign-in script, only when Google mode is chosen
  vendor/g17/v0.1.1/       G17, vendored byte for byte with its manifest.json
  js/crypto.mjs            AES-GCM user key, wrapped with PBKDF2-SHA256 (600000 iterations); field encryption
  js/synthetic.mjs         seeded generator of synthetic people and answers
  js/results.mjs           summary, history, JSON and CSV export
  js/check-page.mjs        wires up the check page
  js/demo-page.mjs         runs the demo walkthrough
tests/                     node --test
```

The other pages (start, agents, admin, policy) and `.github/` were seeded by SovereignWebsite__IaC.

## The agents at work (/admin/agents/)

`site/admin/agents/index.html` and `site/data/agents.json` are built by `tools/agents-status.mjs` from public sources only: each agent's `agent.json` and last commit in its home repository, the cells' pull requests, the code reviews and the security attestations (`tools/agents-sources.json` lists them). The page is plain HTML with no script, so it works without JavaScript; the browser never calls GitHub or Claude.

```
node tools/agents-status.mjs                 # clones the sources shallow, then writes both files
node tools/agents-status.mjs --cache DIR     # reuse clones between hourly runs
```

Where GitHub's API is not reachable it reads pull requests from git refs alone (no titles). Tests: `node --test tests/agents-status.test.mjs`.
