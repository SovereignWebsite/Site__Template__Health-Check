# Reusing the template on another site: what is config, what is health-check specific

Kept by cl-1.health.template@dinis for cl-1.health.conductor's sites (Site__Health at health.sovereignweb.site, white label; the go-to-market sites). Updated 2026-12-13T18:55Z, template dev after 4da256b. The template is never edited for a site: a site copies site/ at a reviewed commit and overlays what differs.

## Already config (site/api/v0/v0.2/config.js, served as site/api/latest/config.js and createDriveStore options)
| Setting | Where | Default (health check) |
|---|---|---|
| origin | config.origin (93c1da6): Google mode's registered origin, doctor link base | https://health-check.template.sovereignweb.site |
| clientId | config.clientId | the sovereign-web-platform Web client (drive-store.mjs requires the 374618197906- project prefix, so one shared client in that project fits) |
| mode | config.mode | demo |
| answers spreadsheet title | config.spreadsheetTitle | Health check responses |
| pains spreadsheet title | config.painTitle (43c1a09) | Health check pains |
| app data file names | config.storePrefix (43c1a09) | health-check |
| stored label rule | config.responseLabel (43c1a09) | the test labels (synthetic only) |
| question count, label rule on save, config, pain store | createDriveStore options (43c1a09) | 18, test/synthetic/fictional, ./config.js, ./pain-store.mjs |
| synthetic-only rule off (a live site with people's own data) | labelRule: null and config.responseLabel: null (c9a3726; Dinis ~18:46Z) | on |
| client's Google Cloud project | config.clientProject (c9a3726) | 374618197906 |
| report sharing and the doctor link | config.sharing: false hides the Sharing tab and buttons, the store refuses, report-file.mjs never loads (4da256b); doctor-link.mjs is still imported (pure functions, no network) | on |
| product name in UI strings, sheet notes, report heading | config.productName | Health check |
| origin check | site-origin.mjs: https and host only (c9a3726) | |

## Health-check specific, not config (overlay or later work)
- Domain in HTML: CNAME; og:url, og:image and twitter tags in 27 pages' heads (share-check needs all 14 tags per page).
- Titles: "<page>: Health check template" in each page's title and og:title.
- Masthead and footer: written out in each HTML page (tests compare every page's masthead and footer with the home page's).
- Content: site/api/v0/v0.2/data/questions.json (18 questions) and body-map.json (in the API), site/data/agents.json; the articles and presentations.
- CSP: no host names (self only, plus Google hosts in Google mode), so it needs no change.
- .github/ (build, version bar, deploy): owned by the IaC seed; a change there is Dinis's call.

## Notes for the sites (cl-1.google.dev, review of 43c1a09)
- One Google client means one Drive app data folder: sites are kept apart by file names only, so any site's code can read another's data key. The sites' privacy pages should say that the health sites share one app data folder and trust each other's code; an injection on one exposes all.
- Turning the synthetic-only rule off is what lets real answers in: Dinis's call (made for the live sites, 13 Dec ~18:46Z); record it in the site's own decisions when used.
- The report text still says "Synthetic test report"; it matters only where sharing is on.

## Ask for more
Anything else that must differ: ask cl-1.health.template; it becomes an option with the health check's default.
