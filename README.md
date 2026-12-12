# Health Check on GitHub Pages

Use fictional answers and disposable test accounts only. This template provides no medical advice. No clinician monitors the site.

Start with the [rehearsal](https://health-check.template.sovereignweb.site/visit/) after deployment, or serve this checkout locally. A successful rehearsal demonstrates the browser workflow with simulated Google services. Live OAuth, cross-browser recovery and delivery to a second account need separate verification.

| Route | What it does |
| --- | --- |
| `/visit/` | Runs the 18-question workflow, uses real browser encryption and simulates storage, a reader grant, mail and replies in page memory. Reload clears the exercise. |
| `/google/` | Opts into Google Identity Services. Once configured, it can change real Drive files, share a report with one address and send or read test mail. |
| `/check/` and `/demo/` | Keep the original in-memory examples with four encrypted fields. They need no OAuth client. |
| `/how-it-works/`, `/privacy/` and `/terms/` | Explain the workflow, permissions and limits. |

## Run locally

From the repository root, run the offline tests with Node 24, then serve the static files.

```sh
node --test tests/*.test.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open [the local rehearsal](http://127.0.0.1:8000/visit/). No Google account, web client or package installation is needed for this route.

The existing Pages workflow builds from `site/` on `dev`. Use `bash tools/check.sh` for the site checks and run the application tests above separately. The keeper reviews the proposed change before the signed squash to `dev`.

## Configure the Google test

The authorised JavaScript origin for both web clients is **`https://health-check.template.sovereignweb.site`**, with no path or wildcard. Keep the existing project branding. Ask the project owner to confirm the APIs, allowed audience, data access and exact origin for each client.

| Web client | Project | APIs and permissions |
| --- | --- | --- |
| Health Check storage | `sovereign-web-platform` · `374618197906` | Enable Drive and Sheets. Request `openid email profile` at sign-in. Request `drive.appdata` and `drive.file` separately for storage. |
| Optional test mail | RiskMandate Internal · `235486550409` | Enable Gmail. Sign in with a riskmandate.ai Workspace test account. Request `gmail.send` for sending or `gmail.readonly` for reading, separately from Drive. |

The owner-supplied public Drive client ID is prefilled in `site/js/visit-config.mjs`. Its registered origin and enabled APIs still need a live check. Add the separate public Gmail **Web application** client ID for this origin in the [Google test](https://health-check.template.sovereignweb.site/google/) tab. Keep the IDs in their respective fields. The browser token flow uses a pop-up. Allow pop-ups for this origin. Never paste a client secret, access token or recovery phrase into an ID field. Leave the original demo settings in `site/js/config.js` unchanged.

Only the Google route loads the external script `https://accounts.google.com/gsi/client`. Its Content Security Policy permits Google Identity Services and the API endpoints needed by the two clients. Keep the rehearsal and other pages free of external scripts. If sign-in fails, check the registered origin, browser pop-up settings and client project before changing the policy.

## How data moves

- `site/js/drive-store.mjs` uses the pinned [G17 v0.1.1 modules](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/tree/0367c5c23f321c7822f7ec3a2b43a21a90df94ce/site/api/v0/v0.1/v0.1.1) in `site/vendor/g17/v0.1.1/`. The visit loader checks the pinned manifest and verifies every release file with SHA-384 before loading the application. The browser encrypts all 18 answer values for the new workflow. The spreadsheet contains one row per check. Drive app data holds the wrapped key and sheet reference. Column headings and file metadata remain visible.
- The user selects answers and reviews the report before granting one named reader access to a separate, readable text file. The app leaves the source spreadsheet private and suppresses the Drive notification. Revoking reader access cannot recall copies.
- `site/js/mail-store.mjs` handles optional Gmail access. Sending a message is a separate action. The inbox filters by the `[Health Check test]` subject prefix and displays plain text. The `gmail.readonly` grant covers the mailbox, even though the app displays only matching messages. Use an isolated test mailbox.
- The site keeps tokens in page memory. Signing out locally does not remove existing Drive grants, delete files or recall messages. Losing the recovery phrase or deleting the wrapped key can make saved responses unreadable. Keep the phrase out of mail, reports and test evidence.

## Two-account acceptance run

Use test account A at riskmandate.ai as the owner and sender. Use another controlled account B as the recipient. Check Workspace sharing policy before using an external address. Use two clean browser profiles for the recovery step.

1. In the first profile, sign in as A. Cancel the Drive prompt once and confirm no files were created. Grant access, save one fictional response and keep the generated recovery phrase privately.
2. In the second profile, sign in as A. Open history without saving. A wrong phrase must leave the record intact. The correct phrase must restore the original 18 values and types, with a single response row. Switching accounts during consent must stop file access.
3. Select a subset of answers, verify the preview and grant B reader access. Confirm no automatic email arrives. Check that B can open only the separate report and cannot see A’s private sheet or history.
4. As A, authorise sending, inspect the recipient and link, then send one test message. As B, open the report from the email and reply in plain text without changing the subject. As A, grant read access and refresh the test inbox. Verify the reply and send a short response if needed.
5. Revoke B’s reader access and verify the link no longer opens the file for B. If the tab closed, use Drive’s sharing controls. Remove the test report, sheet, app data, downloads and messages from the dedicated test accounts. Remove the app’s Google permissions when testing is complete.

Use one writing tab at a time. If a save is interrupted, reopen history before retrying. A failure between creating the spreadsheet and recording its reference can leave an empty spreadsheet. If a send or share is unconfirmed, check Gmail Sent or the file’s permissions in Drive before retrying.

Record the deployed revision, browser versions, step outcomes, answer and row counts, and cleanup status. Keep addresses, answers, identifiers, phrases, screenshots of accounts and credentials out of the evidence.
