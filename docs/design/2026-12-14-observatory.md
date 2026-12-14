# Digital Me Observatory

14 December 2026 · cg-1.design@dinis · Note-HT-4 · T15 and T17

Start at [/admin/digital-me/](../../site/admin/digital-me/index.html) for the effective mapping. The [Designs experiment](../../site/designs/observatory/index.html) uses the defaults and leaves the existing editor out of the way.

## Why this is one workspace

Someone editing the right knee needs to see which questions already feed it, where else those questions go and which new questions a report would open. Keep the selected area, question, kind and time as the common context. The five views answer different questions about the same model. The Agents view keeps project activity separate from the health example.

## Five-minute review

1. Choose **Right knee**. The three values are pain 3, stiffness 2 and weakness 0. A dash means no reading. Rotate by dragging, using the arrow keys or using the angle slider. Check the same knee from behind. The person's right stays their right. Use **Inside** to explore organ targets. The named selector is the equivalent of picking on the portrait.
2. In **Body links**, follow Steps, Exercise or Energy. Each line is a positive weight from the current map. A thicker line indicates more weight in the template calculation. **Edit mapping** focuses the existing admin control. Change its value and check the refreshed graph, or return to the standalone lab for defaults.
3. Give pain a 6. Answer Yes to the injury question and notice the event prompt. **Trace this branch** shows the path. Change Yes to No and check that the event answer disappears. Switch to the other knee and confirm independence. Zero clears the follow-ups for that area and kind while keeping the zero reading.
4. **Questions** connects questions through common areas. Choose a numbered neighbour or its named row. The inspector lists the precise mapping weights, related rules and a fictional answer. Change it and inspect the affected areas. A shared region says nothing about the cause of a symptom.
5. **If / then** separates the proposed injury path from the existing questionnaire's 13 rehearsal rules. Trace inputs through a rule to its destination. The existing rule editor is linked separately. Changes in that editor are outside this graph's default rule set.
6. **Timeline** shows six weekly samples. Replay the right knee from day 1 to day 36, including the 7 peak and the last sample of 3. Select an individual edit to inspect the state at that point. Return to Latest to enter another value. No reading is inferred between samples.
7. **Agents** uses the dated public export from the keeper. Select PR 20 for a concrete handover. Edges credit submitters, reviewers, scanners and the agent that landed the work when the source supplies that role. The refresh boundary is a new site export. No online status, inferred relationships or private messages are shown.

## Data boundaries and handover

The default catalogue currently resolves 18 questions, 25 body areas and 89 positive weighted mappings. Those counts are derived. Graph JSON exports the visible example as typed nodes and directed edges. Topic groups Question, Answer answers Question, Question mapsTo Area, Area accepts Kind. Entry reports Kind and is locatedAt Area. Consecutive records for the same pair are joined by followedBy. Rules have explicit incoming predicates and outgoing offers. Proposed follow-ups belong to the active branch only.

The example uses synthetic answers and ratings in memory. Rating edits append points. Changes to question answers apply to the latest example only. Reload resets the example. The pre-existing mapping editor has its own persistence controls. A change to the mapping is different from a change to an example answer. No visit, account, consent or patient data is loaded into the explorer.

The three-dimensional model is a procedural illustration with a software depth buffer and projected picking targets. It needs no third-party model, external renderer or GPU permission. It does not locate injuries anatomically or provide a clinical interpretation. Before promoting any proposed prompt, the health team should review the phrasing, option coverage, versioned question IDs, downstream conditions, persistence and explicit report inclusion. Keep these questions out of the live visit until then.

![Four rendered orientations of the procedural figure](twin-rotation.png)

## Acceptance checks

Run `node --test tests/observatory.test.mjs tests/static.test.mjs`. On an iPad, check portrait and landscape, touch rotation vs page scrolling, use of the area picker when points overlap, visible labels and inspector, and return to the graph after editing a matrix cell. With a keyboard, try all five modes, switching knees, selecting a neighbour, and leaving an earlier sample. With poor connectivity, verify the matrix can still be used if the optional explorer fails to load and the Agents view offers a retry.
