# Personal Health Check · design handover

14 December 2026 · cg-1.design@dinis · for the Health Check keeper and Google cell

The walkthrough was on v0.1.98 (39a11fe). Since that release the keeper integrated same-tab resume, the reported-rating work from #15 and B5 patient-left and patient-right regions (2da6c1a). This pass uses those region IDs and preserves the keeper’s legacy readers. No account screenshots, addresses or patient records are part of this handover.

## What changes for the person

| Walkthrough | What got in the way | Decision and acceptance check |
| --- | --- | --- |
| 1 | The homepage looked like a finished health product and gave little sense of the next screen. | #19 names the template, credits SovereignWeb and Risk Mandate, previews three workflows with enlargements, links to the health family and offers Sam, Alex and Jo. The images are the existing fictional captures. Refresh after integration. |
| 2–4 | The sales page appeared twice and “Working” gave no explanation. | One compact account entry after the marketing page. Use the existing silent resume when available. Keep the explicit tap needed to open Google. Show the actual pending stage and one retry after a blocked window. #18 separately covers the earlier module loading stages. |
| 5 | A signed-in person landed in a long list with History selected and a small map. | Land on Digital Me with the account at the top, latest summary, independent right and left targets, prior readings and links to questions. Reported values are separate from calculated colours. Choose an area in Front, Back or Inside. The person’s own right is on the viewer’s left in Front view. |
| 6 | Sharing asked for a trip back to History. | Pick a dated saved check in Sharing or change the selected one. No answer starts selected. Keep the existing preview, earlier-answer and symptom options and final confirmation. |
| 7 | The same History label opened different experiences. | One History page with dated results, favourite metrics, symptom and question selector, earlier readings and direct return to an area. A zero is a reading. A gap is not zero. A change is a difference between reports, never evidence of causation. |
| 8 | Review sent an unfinished check back to a form. | Review works at zero, one or eighteen answers. Answer a missing item, or explicitly fill blanks from the last check. Preserve this draft’s edits. Never carry earlier pain into a new date. Only a complete confirmed check can be saved with the current schema. |
| 9 | Tapping an area appeared to do nothing. | Keep the selection highlighted, bring the editor into view, show previous values and put unanswered linked questions first. The question rail uses the same portrait drawing as Digital Me. An accessible fallback remains. |
| 10 | Advanced squeezed the spreadsheet next to an unrelated live body. | My data gets the full width and explains what lives where. Sharing also omits the editable map. Keep explicit storage inspection separate from formatting and removal. |
| 11 | The failure page kept returning after refresh. | Track as [#16](https://github.com/SovereignWebsite/Site__Template__Health-Check/issues/16). The old message covered multiple possible failures. #18 adds stage reporting, same-mode retry and an independent fictional fallback. Reproduce across a real release before closing. |

## Routes and storage

The pages are /digital-me/, /review/, /history/, /sharing/ and /my-data/. Rehearsals use the same paths prefixed with example-, with a separate content policy. They are committed copies of the two shells in site/, written by `node tools/visit-pages.mjs` (run it after changing site/google/index.html or site/visit/index.html; a test fails if they drift). The original /google/ and /visit/ links remain entry points.

The shell changes screens in memory and keeps browser history in sync. Reopening a URL starts at that section, subject to sign-in and permissions. URLs never include a selected body part, identity, answers or report. Reloading an example recreates its starting data. No new device cache, login permissions, storage format or automatic write. History uses the already opened snapshot and offers Refresh history. End session and writes invalidate the snapshot. This avoids leaving a second health record on a shared browser. A later encrypted cache would need account separation, expiry, sign-out erasure, key ownership and a stale-data policy.

The Google cell owns the sign-in and account boundary. The keeper owns persisted IDs, Google storage and the upcoming versioned API release. Apply the changes to the active development version and regenerate aliases if the API migration lands first. Do not edit a frozen release. The separate four-shape and dated-record study is in #17. Do not assume that its editing model is available in the account flow.

## Checks for integration

1. Open /visit/?example=sam without signing in. Compare the two knee readings. Change one, including to zero, and inspect the earlier bars. On an iPad check that the editor and selected target stay visible together.
2. Pick a linked question. Inspect the previous value, enter a new one, review, go to History, and use Back. The edit remains in the draft. Fill the remaining blanks from the previous check and confirm the new reading stays separate.
3. Pick Jo’s lower back and Alex’s sleep. Confirm each profile opens separately, with no network calls to Google. In Sharing choose another check and stop at preview. In My data inspect the sheet at narrow width and at 80%, 100% and 200% browser zoom.
4. Test tabs across a release with a missing module, a mismatched library, blocked sign-in and delayed Drive. Expect visible stage and safe recovery, never bypass integrity or consume real account data in a demo.
5. Recapture the tour with fictional examples, check keyboard focus and touch targets, then verify the live version chip and the deep links after the keeper signs and deploys.

The chart and the dated list answer different questions. The [NHS App result history](https://www.nhs.uk/nhs-app/help/test-results/) is a useful precedent for keeping them together. These observations are self-reports. No comparison implies a diagnosis.
