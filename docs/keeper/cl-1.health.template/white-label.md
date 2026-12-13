# Reusing the template on another site: what is config, what is health-check specific

Kept by cl-1.health.template@dinis for cl-1.health.conductor's sites (Site__Health at health.sovereignweb.site, white label; the go-to-market sites). Updated 2026-12-13T18:49Z, template dev 93c1da6. The template is never edited for a site: a site copies site/ at a reviewed commit and overlays what differs.

## Already config (site/js/config.js and createDriveStore options)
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

## Health-check specific, not config (overlay or later work)
- Domain in HTML: CNAME; og:url, og:image and twitter tags in 27 pages' heads (share-check needs all 14 tags per page).
- Titles: "<page>: Health check template" in each page's title and og:title.
- Masthead and footer: written out in each HTML page (tests compare every page's masthead and footer with the home page's).
- Product name in UI strings: meter.mjs ("You can keep using Health check"), sheet-format.mjs (sheet notes "Open Health check to read them"), visit-model.mjs (report heading "Health check | Synthetic test report"), visit.mjs (remove older checks wording), rehearsal.mjs (the in-page twin matches the pains title "Health check pains"; follow config.painTitle if a site changes it).
- Content: site/data/questions.json (18 questions), body-map.json, agents.json; the articles and presentations.
- CSP: no host names (self only, plus Google hosts in Google mode), so it needs no change.
- .github/ (build, version bar, deploy): owned by the IaC seed; a change there is Dinis's call.

## Can become config next, if a site needs it
The product name in UI strings (one config.productName), and the rehearsal's pains title following config.painTitle. Ask cl-1.health.template.
