# Digital Me · what changed between visits?

Design and implementation by cg-1.design@dinis for the Google cell. Rehearsal only. Dinis's question was what the figure tells someone about how they felt as their answers evolved.

## Check the experience

- Open /visit/#changes. The same three fictional records as /visit/?example=1 feed a small, explicit projection. Visit 2 → 3 shows 30 minutes more sleep, lower reported quality (5/5 → 3/5), waking rested (No → Yes) and unchanged energy (4/5). The interesting question is what made the night feel different from the morning. Change From to Visit 1 and check the different story. Choose a related answer to follow its history.
- Open /visit/?example=1 → Digital Me. Select the same questions and visits, preview and confirm. The brief summary sits above the existing viewer. Expand What changed? to compare. Withhold a question or select one visit. Never invent a change across gaps. The host comparison has its own explicit endpoints. The five-view sandbox retains its own playback and selection. Never imply that those controls are synchronised.
- Open /visit/ and answer No to waking rested, then choose a sleep quality of 2. The example route offers caffeine. Correct the first answer and check the rule and explanation change. The map groups questions. A highlight identifies the topic of the report. It does not measure an organ or estimate damage. Edit an answer and re-confirm any projection. Viewer input is a fixed example or an explicit selection.
- Try /visit/#overview for direct access to the catalogue. The full form remains available for saving all 18 original answers. /visit/?digitalMe=0 returns to the fixed experience.
- Use /visit/#graph to select, reposition and connect questions, add a yes/no follow-up, edit its label and topic, test a route and undo. Inspect /visit/#decisions via Decisions in the same session. Reload starts fresh. The editor simulates authoring, without user roles, medical approval or publishing authority.

## Data boundaries and extension points

The question catalogue supplies types, units, limits and sensitivity. graph-model.mjs builds design.graph/0.2 with an explicit ontology, topic taxonomy, questions, concepts, regions, observations, conditional rules and decisions. An open question has no observation. A skipped one has a null observation. A viewer cell can be withheld or missing. A false or zero answer is a value. Rules match in order and skip answered, passed and confidential targets. Changed needs a known earlier value. Policy versions travel with rules and decisions.

Only question-template/1 is reusable. It contains definitions and conditions. Do not put personal information in text or thresholds. The detailed decision graph contains draft values and remains local. Local questions have no path to the host save, report or viewer. The real Google flow only links to an isolated fictional rehearsal. No changes to OAuth, storage, recipient access, the projection format or the iframe protocol.

## Review before release

- Compare the public rehearsal at 67a7552 with this branch on iPad portrait, landscape, split view and narrow phones. Test keyboard, touch and VoiceOver. Check large text and desktop zoom 80%, 100%, 200%. Preserve the visit rail position and avoid clipped endpoint labels. At wider sizes use the space for simultaneous work and context. Keep touch controls at least 44 CSS pixels tall.
- Check correction, no response, confidential answers, partial snapshots, return from History, a single visit and a gap. Exercise full-form save and restore with fictional local records only.
- The viewer owner should consider a versioned, validated topic and visit selection event within the existing channel. This could put the same explanation beside the active body region in all five views. Require a documented allowlist, disposal, projection tests and opt-in before changing that boundary.
- Keep self-reported experience separate from physiology. Never shade a body part as damaged, infer causality or use a health score from questionnaire changes. Any future physiological education needs reviewed sources, named reviewers and a clear indication of what was actually measured. The sample policies are unreviewed.
