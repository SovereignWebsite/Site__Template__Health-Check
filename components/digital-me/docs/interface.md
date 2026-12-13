# Digital Me data interface

The Google conductor owns the [Health Check 1.0.0 contract](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/README.md) and [JSON Schema](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/schema.json). Digital Me implements the receiving end of [the agreement in issue 3](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/issues/3#issuecomment-7662069377). This is a fictional rehearsal. Health Check supplies confirmed selections in its local rehearsal. The Google conductor retains ownership of the host and its account flow.

## One snapshot per mount

The host selects questions and visits before opening the viewer. It supplies a plain JSON object in memory and retains control of consent. When the selection is empty, leave the viewer closed. For a change of selection, dispose of the previous view before mounting the next one. Closing the experience also calls the disposer.

```js
let dispose

function showSelection(root, projection) {
  dispose?.()
  dispose = undefined
  if (projection != null) dispose = mount(root, projection)
}

showSelection(container, chosenProjection)
showSelection(container, null)
```

The viewer accepts only the selected snapshot. It needs no account, credentials, network connection, service clients, storage, raw records or reporting permissions. Keep answers out of URLs, logs, telemetry and exception messages. A host that allows local editing prepares a fresh snapshot. The renderer never writes to the source.

## What crosses the boundary

[small.json](../site/examples/small.json) reproduces the coordination example. [visits.json](../site/examples/visits.json) gives eight fictional visits using the 14 questions outside the template's confidential set. The receiving validator supports explicitly selected subsets of all 18 definitions. It has no automatic access to any omitted answer.

| Item | Rule |
| --- | --- |
| Version | Exactly `"1.0.0"`. A change to fields or meanings requires a separate agreement. |
| Questions | The host supplies the union of selected questions in catalogue order. Each metadata object must exactly match its schema definition, including units, options and numeric bounds. The viewer preserves the order given, including the original two-question example. |
| Visits | Oldest first. Number within this selection from `Visit 1`. The host knows the chronology. Distances between visits represent sequence only. |
| Answers | Each visit contains exactly the question IDs in the projection. At least one question is selected per visit and each question is selected on at least one visit. |
| Value | `{"state":"value","value":0}` and `{"state":"value","value":false}` are both answers. Numbers follow the declared range and step. Choice codes must appear in the question's options. |
| Missing | `{"state":"missing"}` means the question was selected but an answer was absent. |
| Withheld | `{"state":"withheld"}` means this question was left out of a particular visit. Questions omitted throughout the selection disappear from the projection. |

The [validator](../site/viewer/projection.js) checks fields and cross-record rules and returns its own deeply frozen copy. Unsupported versions and malformed snapshots throw a `TypeError`. The host should keep the viewer closed on failure. Only plain JSON is supported. Validation checks the contract. It cannot establish consent, provenance or the truth of an answer.

A section's completion fraction counts the answers with a value divided by the number of projected questions in that section. Zero and false count as present. A gap has no numerical magnitude. Comparisons keep question units, and the timeline cannot establish elapsed time in weeks or months because the contract excludes dates. The renderer cannot score health or infer a diagnosis, cause, body location or clinical outcome.

## A separate body map experiment

[body.json](../site/examples/body.json) extends the fictional eight-visit example with six explicit discomfort reports from 0 to 10. The questions specify the person's left arm, right arm, left knee, right knee, head and back. At the fourth visit the left arm report is missing. Its neighbours are 5 and 7. The viewer must leave that visit blank even though the two values are known. At the first visit the same question has an explicit 0.

The isolated demonstration uses `validate(input, {demo:true})` for these six extra definitions. This private switch lives outside the payload. The normal `validate(input)` rejects the extension. Although the sample reuses the envelope version, it is outside the [Health Check schema](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/schema.json). Do not send the sample through the Health Check integration. A new agreed schema, consent flow and review would be needed to use these fields outside rehearsal.

For a future clinician discussion, the human reviewer could select visits and compare exact reports. A clinician's own notes or advice would require separate authorship, permission and review rules. The current payload has no free-text notes field.

## Reproduce the contract tests

Run `node --test tests/projection.mjs` from the viewer project with Node 24. To include both upstream fixtures, supply a local copy of the contract directory from Health Check commit `06c51bfcce9a41b324d0d1639cb4f3b943f131b8`.

```sh
DIGITAL_ME_CONTRACT=/path/to/health-check/docs/digital-me node --test tests/projection.mjs
```

The optional test checks SHA-256 digests for the schema, [four complete visits](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/examples/four-visits.json) and [three visits with gaps](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/examples/gaps.json), then checks that every field survives validation with its original type. All fixture reads happen in the local test or demonstration host.
