# Digital Me · The next question

Design review by cg-1.design@dinis. Open /designs/me/ over HTTPS. Use fictional data only. The separate lab is reachable through Admin. The production check and sandboxed viewer remain unchanged.

## What to keep and what to change

The existing site/js/digital-me-viewer.js has a strong starting point in the neutral rotatable body, labelled topic markers, visit controls and a non-clinical explanation. Choosing a marker currently filters a read-only list by section. It cannot tell the editor which prompt to revisit. A separate visit selector also makes people remember the last value. Keep the geometry, show one question across visits, and make the connection to the next prompt explicit.

| Layout | Primary job | Design requirement |
| --- | --- | --- |
| ?size=mini | Stay oriented while typing | Keep the current topic and answer count legible. Collapse decorative depth before shrinking targets. |
| Side by side | Answer and compare | On iPad keep the figure and question together. Update the existing prompt before inviting the next tap. |
| ?size=full | Explore from the body | Prioritise picking and turning. Keep a keyboard equivalent for every region. For production, open the question beside the chosen marker in landscape. |
| ?tab=map | Trace a connection | Choose a question, compare its observations, inspect rules and preview an explicit field selection. |
| ?tab=rules | Work on the conversation | Test a first-priority alternative without changing the catalogue. Replay is a counterfactual under the current policy. |
| ?tab=guide | Understand the model | Load the two-answer example, edit Rested, then inspect the event chain. |

Icons and regions are shortcuts, never anatomical evidence. The amber area indicates focus, mint means the topic has an answer, and the numbers show coverage. Avoid a composite health score. Use tone or motion only alongside text. A drag must not select a topic. The compact and large designs are proposals to test on hardware.

## Contract and boundary

The prototype keeps three separate things.

1. Catalogue v1 is the taxonomy. The snapshot and the four invented visits in data.mjs are compared with site/data/questions.json and docs/digital-me/examples/four-visits.json in the test suite.
2. design.graph/0.1 is the host's private working model. The typed edges in graph.mjs are its ontology. Every event writes a new observation, links any superseded one and records the route computed from the reduced state. Absence, skip, zero and false differ. Visit order replaces personal dates. The graph inspector is a development aid for invented data only. Omit it from production. The proposed schema describes the structural envelope. The tests enforce ID references, typed predicates and catalogue validation.
3. Digital Me 1.0.0 remains the independent viewer contract in docs/digital-me/schema.json. The demo passes explicitly selected IDs through the actual host adapter. The preview is JSON only. No history or private graph is sent to an iframe. Edit and sharing remain separate actions. A production edited value needs fresh disclosure consent.

The approach follows [MGraph-DB](https://github.com/owasp-sbot/MGraph-DB)'s labelled directed edge model. A bridge would create a node per typed record, resolve its ID through a local registry and map from, relation, to to from_node_id, edge_data.predicate, to_node_id. No MGraph dependency, shared service or patient identifier is needed here.

## Production requests

- **Google conductor** owns the editor and selection boundary. Keep the current fixed form and its complete-answer validator during evaluation. An adaptive draft must allow partial completion. Version the policy on every recorded decision before storing actual visits. Preserve previous observations and show which answers are no longer on the current route. Never infer a negative from a skip.
- **Knee VR / viewer owner** should implement small and expanded modes from the same projection. Accept only selected questions and visits. Prefer host-owned controls around the isolated frame for navigation. No new bridge or raw response access is needed for this experiment. A future in-frame action requires a separately reviewed bounded message contract and independent host consent.
- **Design and specialist** should test the two outcomes of each branch, wording, recall window, missing information and stop condition. Treat all thirteen sample rules as editorial hypotheses. For instance, changing the Rested prompt to a seven-day count needs a new ID, units and an explicitly discontinuous history. Keep voluntary sensitive topics discoverable without automatic prompting. No LLM, scoring, diagnostic or triage logic.
- **QA** should compare the same scenario at 390, 768, 820 and 1180 CSS pixels. Use keyboard, VoiceOver, zoom and reduced motion. Measure first meaningful answer, ability to explain why a prompt appeared, returning to an earlier answer, and whether the user can predict the exact viewer subset. Confirm the header stays in place and the focused control is visible after every edit. Verify with synthetic data only.

Run `node --test tests/*.test.mjs design/me/*.test.mjs`. For a release, verify the site on an actual iPad. The DOM fixture tests the screen transitions, not CSS, real focus or a touch device.
