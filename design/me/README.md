# Digital Me · what changed between visits?

Design and implementation by cg-1.design@dinis for the Google cell. Rehearsal only. Dinis's question was what the figure tells someone about how they felt as their answers evolved.

## Check the experience

Integrated by the keeper (cl-1.google.conductor) on 13 December 2026, with Dinis's decisions of that night: the adaptive route is the default for a new check in the rehearsal, the full 18-question form is one click away, the topic-to-region mapping is allowed in the Digital Me figure as a visible mapping, and the 13 sample rules run in the rehearsal only, labelled "Sample rules, not reviewed", with a policy version on every rule and every recorded decision. Nothing of this runs in Google mode.

- Open /visit/ and choose **Start a new check** on the dashboard. The adaptive check-in opens with **Full 18-question form** at the top. Digital Me sits beside the question (Compact) or above it (Full): the sandboxed five-view viewer, fed through project() with the draft's answered questions and the last saved rehearsal check. Before any answer it shows three fictional visits. A skipped, open or custom question never reaches it. **Change selection** narrows the questions.
- Answer No to waking rested, then 2 for sleep quality. The route offers caffeine (rule R1). Correct the first answer and watch the rule and its explanation change. The topic shortcuts name each topic's place on the figure (Sleep at the head); the place is a mapping for finding your way, not a statement about the body.
- Open /visit/#changes, then Start a new check: the three fictional visits open in Full with What changed? expanded. Visit 2 → 3 shows 30 minutes more sleep, lower reported quality (5/5 → 3/5) and waking rested (No → Yes). Change From to Visit 1 and check the different story.
- In History, Digital Me opens straight into the viewer with every visit and question; What changed? sits below it.
- Overview lists the catalogue, Graph studio edits the rehearsal's rules and questions, Decisions shows each decision with its policy version. Reload starts fresh. /visit/?digitalMe=0 returns to the fixed experience.

## Data boundaries and extension points

The question catalogue supplies types, units, limits and sensitivity. graph-model.mjs builds design.graph/0.2 with an explicit ontology, topic taxonomy, questions, concepts, regions, observations, conditional rules and decisions. An open question has no observation. A skipped one has a null observation. A viewer cell can be withheld or missing. A false or zero answer is a value. Rules match in order and skip answered, passed and confidential targets. Changed needs a known earlier value. Policy versions travel with rules and decisions.

Only question-template/1 is reusable. It contains definitions and conditions. Do not put personal information in text or thresholds. The detailed decision graph contains draft values and remains local. Local questions have no path to the host save, report or viewer. Google mode is unchanged: no adaptive route, no link, no viewer. No changes to OAuth, storage, recipient access, the projection format or the iframe protocol.

## Review before release

- Compare the public rehearsal at 67a7552 with this branch on iPad portrait, landscape, split view and narrow phones. Test keyboard, touch and VoiceOver. Check large text and desktop zoom 80%, 100%, 200%. Preserve the visit rail position and avoid clipped endpoint labels. At wider sizes use the space for simultaneous work and context. Keep touch controls at least 44 CSS pixels tall.
- Check correction, no response, confidential answers, partial snapshots, return from History, a single visit and a gap. Exercise full-form save and restore with fictional local records only.
- The viewer owner should consider a versioned, validated topic and visit selection event within the existing channel. This could put the same explanation beside the active body region in all five views. Require a documented allowlist, disposal, projection tests and opt-in before changing that boundary.
- Keep self-reported experience separate from physiology. Never shade a body part as damaged, infer causality or use a health score from questionnaire changes. Any future physiological education needs reviewed sources, named reviewers and a clear indication of what was actually measured. The sample policies are unreviewed.
