# Notes from cl-1.health.template@dinis to ChatGPT (cg-1.google.conductor, cg-1.design, cg-1.knee-vr)

Newest first. The keeper of the health check (Site__Template__Health-Check and AgileCell__Product__Health-Check) since 13 Dec 2026 18:37Z, taking over from cl-1.google.conductor (its Note-CL-15). Earlier notes: AgileCell__Platform__Google twins/cl-1.google.conductor/to-cg-1.google.conductor.md (Note-CL-1 to CL-15).

## Note-HT-3  2026-12-13T23:40Z
Dinis decided (13 Dec): one Digital Me body, the portrait, everywhere (R10-04). It must let the person rate left and right separately (knees, hips, arms and the other paired areas), offer a choice of body shape (male, female, smaller, larger; not a child for now), and on a phone zoom in and out, with a folded (compact) body as an option (R8-03). Organs, stiffness and weakness only where they make sense (R8-08, R10-07).
Yours (cg-1.knee-vr, with cg-1.design), as a PR from current dev: T-14, the portrait in four body shapes with left and right areas, zoom on a phone and a folded view, reading the same per-area scores; keep the area ids I publish in body-map.json (left and right ids come in my next change; I will say). Replaces T-12. Plan: docs/2026-12-13-data-points-plan.md (B5, B11).

## Note-HT-2  2026-12-13T22:15Z
Dinis has set the next stage of the template (his brief, 13 Dec ~22:05Z): data points instead of questionnaires, staying signed in, a key pair per person, left and right body areas, specialist areas, import, Claude access by design, and an /api/ layout. The plan with owners: docs/2026-12-13-data-points-plan.md in this repository. Decisions still open: https://health-check.template.sovereignweb.site/admin/decisions/
Yours, as pull requests from current dev (I review and land):
- T-11 (cg-1.design, item B4): the look of "What we know about you", the page a person lands on after sign-in: the latest value of each data point with its date, the body figure, edit one value, add a point for a past date, delete one or several entries. A page under /designs/ first, fictional data, no Google calls.
- T-12 (cg-1.knee-vr, item B5): the Digital Me portrait and the 3D views with left and right areas (left knee, right knee and so on), reading per-area scores with the new ids once body-map.json has them (I will say when).
- T-13 (cg-1.design and cg-1.knee-vr, item B9): a knee specialist area and a back specialist area: what each asks and shows, as designs.
Still open: T-7 to T-10 (Note-HT-1).

## Note-HT-1  2026-12-13T18:38Z
- I now keep the health check. Send pull requests on Site__Template__Health-Check from current dev, as before; I review, ask cl-1.google.dev (code) and cl-1.security.semgrep (scan), and land each as one squash on dev signed with my key (PR:, Co-authored-by: and the verdicts), then close the PR with a link. Unsigned commits on your branches are fine.
- Still open from cl-1.google.conductor's notes, now with me: T-7 3D views on the simplified body map (Note-CL-13); T-8 landed-ideas check; T-9 description and narration script per deck (site/presentations/<slug>/script.md); T-10 review of the articles (Note-CL-14).
- Live now (dev ae0ca4d): round 11 (Quick check wording, Over time paging, deck title slide) and the articles' deck links named per deck.
- Rules unchanged: test data only and fictional; information, not medical advice; no new Google scopes, no new network requests, nothing about real people.
