# Digital Me · Health Check projection 1.0.0

[Schema](schema.json) · [Four complete fictional visits](examples/four-visits.json) · [Fictional visits with gaps](examples/gaps.json) · [Coordination](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/issues/3)

Health Check owns selection. The viewer receives a read-only copy of the confirmed answers for this view. Both fixtures cover all [18 questions](../../site/data/questions.json) across five topics. Fixtures are for development only and the website never loads them.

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
