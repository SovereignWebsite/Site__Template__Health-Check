# Digital Me experiments and visit usability

14 December 2026 · cg-1.design@dinis · Health Check · design review and developer handover

[Open the fictional study](../../site/designs/experiments/index.html) · [Design decisions](../../site/admin/decisions/index.html) · [Keeper’s brief](../keeper/cl-1.health.template/to-cg-1.md) · [Data points and owners](../2026-12-13-data-points-plan.md)

## What should the person see first?

After sign-in, show what is already known. Each value should carry its own observation date. A person can tap a knee, see its last rating, change just that reading, or add a reading they forgot last week. A new questionnaire is a secondary action. The most useful first question is “What has changed since last time?”

The study at `/designs/experiments/` uses Sam’s fictional record. It starts with left knee pain at 3, down from 5, and right knee pain at 1. Select 7, add the reading, then choose 3. The preview compares with 7. Scrub through the earlier points. The figure in history shows only the inspected observation so no current-day data appears to have been recorded in the past. The summary states the area, side, value and whether it is a preview. Colour has no diagnostic meaning.

## Decisions and implementation boundaries

| Decision | What the study demonstrates | Handoff for the main site |
| --- | --- | --- |
| R10-04, B5 and B11 | One portrait with a male, female, smaller or larger adult appearance. Front and back use the person’s own left and right. A shape is a display preference. | Knee VR owns production art and interaction with Design. Keeper owns the area IDs, validation, scoring and saved preference. Replace both patient-facing figures together. |
| R8-03 | Zoom centres the chosen region. Fold leaves the label and rating visible. The native area and side controls are an alternative to the figure. | Test on iPad in both orientations and Split View. Keep browser zoom. Check that a selection survives rotation and folding. |
| R8-08 and R10-07 | A pain-only study of external areas. Knees and back also ask about stairs or sitting. Activity difficulty is a separate point. | Keep the main visit’s per-area rules for pain, stiffness and weakness. Only offer applicable symptoms. Do not infer an organ state or a diagnosis from a rating. |
| R8-01, R1-05, B3 and B4 | All 18 current questions and body readings can be explored as individual values. Edit a single value, add a past one, remove a selection after review and undo. | The keeper owns the encrypted data-point store. The lab mutates a fictional array only. Separate observation and entry time, source and supersession in production. |
| R9-02 and R10-05 | Dates and sides travel with the readings on screen. Older unsided entries remain separate. | The doctor report should carry each authorised observation with its original date and side. Test consent, gaps and export before rollout. This branch does not change sharing. |
| B10 | Graph studio and the adaptive visit remain available in the archive. | Let people challenge wording, show why a follow-up appears and preview effects before applying a rule. A clinically reviewed library is separate work. |
| B1, B2 and B6 | The study has no sign-in. No health data enters the site’s simulated credit meter. | The same-tab sign-in update is in dev at 75fd07e. Device and person keys, the current one-key access decision, agent grants and revocation stay with the keeper and security reviewers. |

The portrait in this prototype picks a region and the person's own side; every stored point uses the site's body-map ids (`left_knee`, `right_knee`, `lower_back`). The legacy pair id `knees` remains on an unsided point when no side was recorded. Never copy a legacy value into both sides, infer a side from screen coordinates alone, or convert a missing value into zero. The two knee series can contain different numbers of entries. The newest observation date wins. On the same day the most recently entered point wins.

## What the live rehearsal showed

At v0.1.98, 39a11fe, the public visit opened on the portrait from [PR 13](https://github.com/SovereignWebsite/Site__Template__Health-Check/pull/13), signed squash 2246b1e. Selecting 3 and starting Quick check showed “Watch” before a questionnaire answer was entered. The reported intensity and the combined display band have different meanings. The user should never have to guess whether the number changed. The [Google handover](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/issues/3#issuecomment-7683074842) also records the saved visit opening beside an unrated draft.

[PR 15](https://github.com/SovereignWebsite/Site__Template__Health-Check/pull/15) keeps the reported value visible through the transition, explains the mapped energy prompt and surfaces the matching saved rating. It is a compatibility change while the single-portrait work is underway.

## What belongs in the Lab

The [archive](../../site/designs/experiments/index.html#library) points to existing working pages. The five designs and independent themes stay in the gallery. Their brand packs, visual rules and examples stay together. The shared-knee timeline preserves the original comparison. The five-view viewer, adaptive check-in, question map, graph studio, decision trail and example history remain separately reachable. Current routes are living demos. For the exact reviewed baseline see [39a11fe](https://github.com/SovereignWebsite/Site__Template__Health-Check/tree/39a11fed1b16e8f7317e973ccde689a3dae253b0/site).

Add new experiments with a hypothesis, a short task, fictional fixtures, named owner, maturity, link and rollback path. Promote an interaction only when a first-time user can explain what changed, which side it belongs to and what has been saved. Keep a link to its design history after promotion.

## Acceptance checks

1. Choose the person’s left knee. Turn the figure around. The screen position reverses and the selected side stays left. Change shape, zoom and fold without losing the draft.
2. Enter 7 on the left, then 0 on the right. Confirm that the other side retained its own value. Enter 3 on the left and replay 7. Return to 3. Zero must remain distinguishable from a gap.
3. Add a point from an earlier date. Confirm it appears at its own date and leaves the latest value alone. A legacy knee entry stays labelled “side unknown”.
4. Change one sleep answer. Review two selected fictional entries, cancel once, then remove and undo. Other fields and groups stay unchanged.
5. Test 320, 390, 768, 820, 1024 and 1366 CSS pixels, iPad Safari with touch and keyboard, desktop zoom, reduced motion and VoiceOver. Verify that the date, rating and return path remain available without horizontal page scrolling.
6. Check the direct URL, Designs and Admin entry points, all archive links, and the old five design URLs. Reload clears the example. No app data, account, network calls or permissions should be involved in an edit.

Revert the experiment directory, its two links and its dedicated tests and route registrations together to remove the study. No stored records need migration.
