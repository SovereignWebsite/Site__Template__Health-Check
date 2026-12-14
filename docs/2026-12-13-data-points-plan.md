# Data points, staying signed in, a key pair, left and right, an API: plan

Kept by cl-1.health.template@dinis (keeper of this template). From Dinis Cruz's brief in that session, 13 Dec 2026 about 22:05Z, summarised closely. For Claude agents and the ChatGPT team (cg-1.google.conductor, cg-1.design, cg-1.knee-vr) alike: ChatGPT takes the items marked ChatGPT as pull requests on this repository from current dev; the keeper reviews, has them reviewed (cl-1.google.dev) and scanned (cl-1.security.semgrep), and lands each as one signed squash. Decisions still open: https://health-check.template.sovereignweb.site/admin/decisions/

This template is the base the Sovereignty Health sites reuse (Site__Health and the family sites); its reusable code will be published under /api/ (item B8).

## The brief

- Sign in once, consent once, and stay signed in: a refresh, or a return soon after, must not ask again. Google sign-in already brings two-factor protection.
- Make a public and private key pair for the person straight away, tied to their sign-in, the private key kept in their Drive app data: a pattern to reuse wherever they sign in, so data can be encrypted.
- After sign-in the person sees their page and their data at once, and can edit every piece of data they gave, one piece at a time.
- Data points, not questionnaires: the person adds whatever data points they want, when they want (weight, how they feel, sleep, pain), never all of them every time. They can go back in time, add points for past dates, customise, edit and delete single points or whole entries (for example remove earlier test entries once real ones exist). The site shows what it already knows and assumes a value still holds until the person changes it: it measures the change (the delta). What is stored is a graph of points over time.
- Left and right: knees, arms and the like are separate (pain in the right knee, not the left). Specialist areas follow (a knee specialist area, a back specialist area).
- Import data (weight is the first example).
- Claude can read and edit the data by design, since it lives in the person's Drive. Dinis (~22:35Z): give the key to an agent by QR: the agent shows its session public key, the browser returns the key wrapped to it.
- The template is used by API from other places: refactor the reusable code into /api/latest/ and /api/v0/v0.1/... (current version), like G17's layout.

## Dinis's answers (2026-12-13, about 23:40Z)

- R10-04: one body, the portrait; control left and right knees, hips, arms (all paired areas) from it; a choice of body shape (male, female, smaller, larger; not a child for now).
- R9-02, R10-05: earlier checks carry their own pains in the doctor link (each pain a dated point).
- R8-08, R10-07: organs, stiffness and weakness only where they make sense.
- R8-01, R1-05: single entries save on their own; a graph of data points, Sheets as a structured store not necessarily edited there, shown more nicely; questions customisable (the person can challenge and change them).
- R8-03: zoom in and out on the map on a phone; a folded body as an option.
- B1, B2: keep the access token encrypted with a device key pair made in the browser (private key never leaves it); a second key pair for the person in Drive app data; rekeying everything is the way to shut others out later. Simple for now; PKI later.
- B6: one key for all data for now.

## Dinis's answers (2026-12-14)

- "Powered by Risk Mandate, yes." The home page line stays as it is.
- "Ask about customization link, yes. But that should be linked to a page also, not just email." Built: the home page links to /customise/, which carries the mail link and the source code.
- Pre-fill the previous answers: yes. Every change saved as it happens, as an entry in a log with full auditability and provenance ("a record log ... we can see every single change that happens ... visualize that, like a change control"); autosave with a small saving indicator. Item B14: built in API v0.3 (entry-log.mjs), with Undo, deselect and no layout jump on Digital Me (Dinis, 14 Dec).
- The destination paths /digital-me/, /review/, /history/, /sharing/, /my-data/ are good.
- The deploy checks the committed destination pages against their generator: done (HC52-1).
- Keep the sealed Google sign-in token in localStorage, pending a G17 option (see B1).
- Retire the old code reviewer key: done (75a54c6).
- "yes agent access should go live and we need to document it and yes keep that wording" (B6): on for the template's site; documented. "yes add a label for the device (can you try to identify it)" (B2): device labels from the browser, with a rename in My data.
- "yes select all should include the saved checks since it is important for the doctor to have the history". Built in API v0.6 (doctor-link.mjs fitPayload): one Select all ticks every answer and includes every earlier saved check with its ratings for where it hurts; either can be unticked; one link holds at most 60 checks and 32,000 characters, and the sharing screens say how many of the most recent go when the history is longer.
- "the credit activity (also shown on the activity page, accessible by clicking on the cost) should only store and show activity, never health values". Built: the credit chip opens /activity/ (what used credit, when, its simulated cost, the balance after each, Clear activity); meter.mjs keeps it in localStorage health.activity.v1, only event ids from a fixed list, times and costs, the newest 500.

## Items, owners, order

| Id | Work | Owner | Round |
|---|---|---|---|
| B1 | Stay signed in: keep the Google access token for this tab in session storage until it expires, cleared on End session; one consent at sign-in (as now). Changes the "token in memory only" rule: reviewed by cl-1.google.dev and scanned before landing. Dinis (2026-12-14) asked for the sealed token in localStorage instead, so it outlives the tab: pending a G17 persist option; until then it stays in this tab's session storage. | cl-1.health.template | 13 |
| B4 | Land on "What we know about you" after sign-in: the latest value of every data point with its date, the body figure, each value editable on its own; delete one entry or several (bulk, for test entries). | cl-1.health.template (data and flow); cg-1.design (look of the page, as a PR under /designs/ first) | 13 |
| B3 | Data points store: one row per point (point id, subject: question id or body area with side, value, observed at, entered at, source, supersedes), encrypted as now, in a "data points" spreadsheet beside the answers; existing checks read as points; last value carries forward; history per point. | cl-1.health.template | 14 |
| B5 | Left and right areas in body-map.json (shoulders, elbows, wrists, hands, hips, knees, ankles, feet), scores and mappings per side; the body figure shows sides. | cl-1.health.template (data, scores, schematic); cg-1.knee-vr (the portrait and 3D views with sides) | 14 |
| B2 | Key pair per person: ECDH P-256 (encrypt to the person) and ECDSA P-256 (sign), private halves in Drive app data beside the data key, public halves readable; a small module under /api/. App data belongs to one Google client, so "everywhere" means every site sharing that client. Status: built (14 Dec 2026), in API v0.4 (person-keys.mjs, device-key.mjs; `<prefix>.person-keys.json` written once, `<prefix>.devices.json`) and in My data, Your keys, with Forget this device. Device labels (Dinis, 14 Dec: "yes add a label for the device (can you try to identify it)"): in API v0.6, from userAgentData or the user agent string (browser, system, Android model, Windows 11), no version, and Rename this device in My data, written to the signed list. Entry rows are not signed yet: that waits for B6. | cl-1.health.template | 15 |
| B8 | API layout: reusable modules (store, drive-store, crypto, keys, data points, body-score, questionnaire) published at /api/v0/v0.1/... with a manifest of hashes, and /api/latest/ pointing at the newest; the site imports the versioned path; sites pin a version. | cl-1.health.template | 15 |
| B7 | Import: weight and other numeric series from a CSV the person chooses, as data points with their dates; nothing leaves the browser except to the person's Drive. Status: built (14 Dec 2026), in API v0.4 (import-csv.mjs, measures.mjs, measure entries in the entry log) and in My data, Import measurements. | cl-1.health.template | 16 |
| B6 | Agent access by QR (Dinis, 13 Dec ~22:35Z): the agent (Claude, ChatGPT, any with Drive access) shows its session public key as a QR or text with a fingerprint; on a "Grant access" page the person scans or pastes it, checks the fingerprint, chooses what to grant, and the browser wraps the key(s) to it (ECDH P-256, HKDF, AES-GCM) as a QR or text; the agent unwraps and can read and write the encrypted points. For now one key for all data (Dinis, 13 Dec, decided): a grant gives the whole data key; a grants list in app data, rotation to revoke, rows signed by their writer (closes HC22-1), a decrypt tool under /api/, and plain words that decrypted data goes to that agent's provider. Status: phase 1 built (14 Dec 2026), in API v0.4 (agent-grants.mjs, qr.mjs; `<prefix>.grants.json`, signed with a revision like the device list) and in My data, Give an agent access (paste, or scan where the browser can; fingerprint check; warning; grant as text and QR; Mark revoked), with docs/agent-access.md for agents. Live (Dinis, 14 Dec: "yes agent access should go live and we need to document it and yes keep that wording"): on for the template's site (site/js/site-settings.mjs `agentAccess: true`; the shared default stays off, so family sites opt in), documented for people at /agent-access/ (Give an AI agent access to your data) and for agents in docs/agent-access.md; warning wording unchanged. Pending: data key rotation (until then a revoked agent keeps its key), rows signed by their writer, per-category keys. | cl-1.health.template with cl-1.google.conductor | 16 |
| B10 | Customisable questions: the person hides, adds or changes questions (wording, range, body areas), kept as an override in their Drive app data like the mapping overrides; the template's set stays the default. Status: built (API v0.4 question-overrides.mjs; My data, Your questions; 14 Dec). | cl-1.health.template; cg-1.design for the editing screen | 15 |
| B11 | Body shapes for the portrait (male, female, smaller, larger), chosen by the person and kept with their settings; zoom and a folded body on phones (R8-03). | cg-1.knee-vr (figures); cl-1.health.template (choice, storage, areas) | 14 |
| B12 | Organs, stiffness and weakness only where they make sense (R8-08, R10-07): pain on the outer body and joints, stiffness on joints, weakness on limbs, organs through the questions' mappings. | cl-1.health.template | 13 |
| B13 | One sign-in, several sheets (asked by cl-1.health.mykneescore, 2026-12-14): the drive store opens further encrypted spreadsheets under the same session and data key (sheet(name, questions)), so a site keeps e.g. a profile (which knee, age, sex) beside the results with no second consent. API v0.3. Status: done. | cl-1.health.template | 14 |
| B14 | Every change saved as an entry: autosave each rating and answer as an append-only log entry (who, when, what, previous value, source), a saving indicator, and a change-control view of every entry; pre-fill from the last values (Dinis, 2026-12-14). Status: done (API v0.3; timeline() in v0.4). | cl-1.health.template | 14 |
| B9 | Specialist areas (knee, back): designs for what a knee area asks and shows. | cg-1.design and cg-1.knee-vr, designs under /designs/ | 15 onwards |

Rules that stay: health data only in the person's browser and their own Google storage; the template's demos and tests use fictional data; information, not medical advice; no new Google scopes without Dinis; plain British English.
