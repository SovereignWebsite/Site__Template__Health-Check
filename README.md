# Site__Template__Health-Check

sovereignwebsite.github.io/Site__Template__Health-Check: a template for a **sovereign health check**, a short, general wellbeing check whose answers stay in the person's own Google account. A real customer's site is made from a copy once the owner agrees.

A template, not medical advice. Please enter test data only. Your data stays in your own Google account.

## The principle

All of a person's data is stored only in their own Google account: a spreadsheet in their Drive, plus the Drive app data folder. We hold nothing. Sharing with a doctor comes later.

## Status

- **Demo mode works now.** Everything runs in the page: an in-memory twin of the spreadsheet and of the app data folder, which lives only for the life of the page. No browser storage, no cookies, no tracking, no Google calls.
- **Google mode waits on the site's own OAuth client.** `site/js/config.js` has `clientId: ""` and `mode: "demo"`. `GoogleStore` in `site/js/store.mjs` outlines the calls it will make (Google Identity Services token model, incremental: sign-in asks for `openid email profile` only, and `https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file` are asked for on the first save, with `include_granted_scopes: false`; a token holding any other scope is refused; the token goes only to `www.googleapis.com` and `sheets.googleapis.com`; Sheets values append and get on a spreadsheet it creates; Drive files in `appDataFolder`; tokens in memory only) and throws "not configured: needs the site's own OAuth client" until a client id is set. It has not been run against Google yet. Switching it on also needs `https://accounts.google.com/gsi/client` added to each page's `script-src`.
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

They check the questions against the schema rules, the synthetic generator, the crypto round trip, the demo store, the Google store stub (incremental scopes, scope refusal, the host allow-list, error codes) against a stand-in for Google, the passphrase length and key derivation bounds, that a moved encrypted cell fails to open, that `site/js` uses no browser storage, cookies, eval or remote scripts, that every page carries the notice and the Content-Security-Policy without `'unsafe-inline'`, and that no page has inline styles or root-absolute links. Before a push, `bash tools/check.sh` runs every check the deploy runs.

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
  js/config.js             mode and OAuth client id (empty)
  js/questionnaire.mjs     render the form, validate, collect answers
  js/store.mjs             DemoStore (in-memory twin) and GoogleStore (stub)
  js/crypto.mjs            AES-GCM user key, wrapped with PBKDF2-SHA256 (600000 iterations); field encryption
  js/synthetic.mjs         seeded generator of synthetic people and answers
  js/results.mjs           summary, history, JSON and CSV export
  js/check-page.mjs        wires up the check page
  js/demo-page.mjs         runs the demo walkthrough
tests/                     node --test
```

The other pages (start, agents, admin, policy) and `.github/` were seeded by SovereignWebsite__IaC.
