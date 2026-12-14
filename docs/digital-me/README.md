# Digital Me · Health Check projection 1.0.0

[Schema](schema.json) · [Four complete fictional visits](examples/four-visits.json) · [Fictional visits with gaps](examples/gaps.json) · [Coordination](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/issues/3)

Health Check owns selection. The viewer receives a read-only copy of the confirmed answers for this view. Both fixtures cover all [18 questions](../../site/api/latest/data/questions.json) across five topics. Fixtures are for development only and the website never loads them.

## Host

Call [project(questions, selections)](../../site/js/digital-me-adapter.mjs) with the trusted Health Check v1 question array and one entry per explicitly chosen visit, oldest first. Each entry has the source answers and a nonempty array of selected question IDs. For example, in a local test using the site's catalogue:

```js
const snapshot = project(questions, [
  { answers: { exercise_days: 0, wake_rested: false, mood: 3 }, ids: ['exercise_days', 'wake_rested'] },
  { answers: { wake_rested: true }, ids: ['exercise_days'] }
]);
```

The first visit preserves zero and false. The second shows missing exercise days and a withheld rested answer. Mood disappears entirely. The UI can apply a common selection to several visits. The projection also supports a different selection for each visit.

## Viewer

Implement `mount(root, projection)` inside the isolated viewer. Return a function that releases listeners and rendering resources. Use one fresh mount per snapshot. Read the JSON object from memory. Do not open a file, call the host for more records, use network or storage APIs, or interpret the data clinically.

- Accept exactly `version: "1.0.0"`. Stop on unsupported versions. Coordinate a new version and fixtures before changing fields or meanings.
- `questions` is the union of selected IDs in catalogue order. Group by section. Each question has id, text, section, type and unit. Number and scale also have min, max and step. Choice has options with value and label. Use the supplied display labels as text.
- `visits` is chronological. Labels are Visit 1 through Visit N within this projection only. A label has no meaning across mounts. Each answers object has exactly the projected question IDs.
- A value cell carries a number on the question's scale, a boolean or a choice code. A missing cell was requested but absent (including null or an empty input). A withheld cell was excluded for that visit. Both lack a value. Show gaps explicitly. Do not substitute zero or interpolate.
- The schema constrains shape, metadata and typed ranges. The host additionally enforces matching IDs across arrays, contiguous labels, at least one selected question per visit and the union rule. Empty selections, duplicates, unknown IDs and invalid values fail before mounting.
- Never include names, dates, original visit IDs, account information, contact details, report permissions, credentials, keys, source objects or service handles. The host and receiver freeze their own copies because structured cloning does not preserve frozen properties.

## Compatibility

[Maestro's study](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/tree/fd1155cc25c0b9d896c543fff3b64e68b6dd361c/site/digital-me) uses the same question IDs and types. Its global model includes every fictional visit, assumes November dates and filters answers in the viewer. That visibility control cannot enforce disclosure. The adapter replaces the global model with a selected series. A graph can derive topic nodes from sections and answer nodes from the corresponding cells. Preserve each gap and use only the same projection for the timeline, text and figure.

The [Design lab](../../design/lab/README.md) stays independent. Its Reader view starts empty and previews a copy. Digital Me follows that interaction while keeping report sharing, the lab's example history and account flows separate.

Run `node --test tests/digital-me-adapter.test.mjs` from the repository root to check projection and fixture parity.

## Try it in Health Check

From a checkout of the PR branch run `python3 -m http.server 8080 --bind 127.0.0.1 --directory site`. Open [the local rehearsal](http://127.0.0.1:8080/visit/), or the live one at https://health-check.template.sovereignweb.site/visit/. Use fictional test answers only.

1. Enter answers or choose **Fill with sample answers**. Edit Sleep to a recognisable number and return to **Review**. Open **Digital Me** without saving.
2. The viewer opens straight away with every visit and every question (Dinis, 13 Dec 2026: "why do we need these screens? since it will be much better to go directly to" the viewer). Turn the figure and switch topics. Text view carries the same values. **Change selection** opens the picker with the current selection ticked; **Show in Digital Me** goes straight back to the viewer with only the ticked answers.
3. Close the view and save the encrypted check. In **History**, choose **New check**, enter different values and save again. Open **History → Digital Me** and select both checks. Compare Visit 1 with Visit 2.
4. Change selection to remove a question, then close and reopen: it opens with everything selected again. Closing clears the Digital Me selection and preserves the source checks. Rehearsal checks disappear on reload. The report picker is independent.

The rehearsal shows the control, locally and on the live site (Dinis, 12 Dec 2026: Digital Me is part of the health check). Use `/visit/?digitalMe=0` to turn it off for a rehearsal. The switch only changes visibility and never selects an answer. Google mode keeps the feature off until sharing and export are designed. Nothing enables Google records. The [Digital Me component](../../components/digital-me/README.md) supplies a locally bundled renderer with pinned Three.js. Its editable demo stays outside the published site. All scripts are local.

The host creates a sandboxed frame with scripts only, an opaque origin and a static document. The parent transfers a fresh MessagePort to that frame. After a ready signal the port delivers the projection once. The host accepts bounded height updates to avoid a nested scroll area. Closing or navigating removes the frame and closes the channel. The viewer can load local code and styles. Its policy blocks connections, workers, forms and embedded content. Review the code of any replacement renderer before bundling it.

Run `node --test tests/*.test.mjs design/lab/*.test.cjs`. With Python Playwright and Chromium installed, run `python3 tools/digital-me-browser.py`. The test intercepts requests and serves files from the checkout only. Optional environment variables are CHROMIUM for a local browser executable and AXE for a local axe.min.js file. Test Safari and touch controls on a physical iPad before promotion.
