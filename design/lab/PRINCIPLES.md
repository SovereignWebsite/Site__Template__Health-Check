# Design rules from round 02

Dinis Cruz and cg-1.design@dinis · 12 December 2026 · proposed for these tools. This is a handoff to the implementation owner. It is separate from the Factory’s official standards and ratings.

## What to keep when forking

Start at **Admin → Design packs**. Each numbered route `/designs/lab/?pack=1` through `?pack=5` includes a design goal, intended audience, mood board, graphic assets, typography, interaction examples, mistakes to avoid and a user exercise. Download **Brief JSON** and **CSS tokens** with the artwork. The brief is built from static guidance. It never serialises the live example. The five live demos use `?design=1` through `?design=5`. `?gallery=1` opens the chooser directly. Only the demo route uses explicit simulation.

- Edit `briefs.js` when the goal or evidence changes. The live page and downloadable brief must agree. Keep an authored palette per layout in `common.js`. A user's change belongs to that layout. Audit a full matrix of layouts and palettes using one unchanged example.
- Treat a theme as interchangeable styling. A design changes the first question, interaction or evidence. Demonstrate a restrained professional direction, a friendly direction and one surprising direction, then explain who benefits from the others. If two approaches differ only by colour, revise the weaker one.
- Keep the scene artwork in the repository. Use the supplied WebP files as editorial illustration. The original image model outputs were encoded for the web. The custom SVG plates are decorative covers. Use code to draw any live chart, comparison or scope from domain objects. State quantities, errors and outcomes in text as well.
- Use motion for a brief reveal, a change in scope or cause and effect. Do not move a button while a user reaches for it. Keep the same information in the reduced-motion view. Reserve the illustration’s dimensions before load.
- Expose the API and source alongside a fictional demonstration. A prospective buyer can ask for one reusable component. Never include a visit, file list or token in the enquiry. A mail draft must be reviewable before sending.

## Finding 01 · Lost navigation

**Observed** on Health Check v0.1.10. The images before and after Account show the header and mode notice leaving the viewport. The original workspace uses native section links for Account, Stored data, History & export and Questionnaire. The rail sticks only after the page has scrolled. Its starting position is already lost. This is visible immediately on a normal action. Severity is higher when the disappearing notice identifies a real account.

**Developer acceptance** for the Full check owner. The design lab illustrates the pattern under “Shared design principles” in every pack. The original route has its own release path.

1. Keep one masthead, mode indication and section navigation mounted. Make the selected section and label explicit with `aria-current`. Preserve the existing deep links, browser Back, unsaved forms and current authentication state.
2. Update the adjacent panel in place. A tall panel may scroll independently on a wide screen when the focus order and keyboard remain usable. At narrow widths use a compact persistent section control and one natural scroll region. Avoid two nested touch scrollers. Keep a readable no-script fallback.
3. On a tap, retain focus on the activated item and announce the new section. Provide a skip link to the panel. On close return focus to the opener. On direct navigation focus the heading without scrolling the chrome off screen.
4. At fixed viewport size record x, y and dimensions of the same menu item before and after each section change. Allow one CSS pixel for rounding. Confirm mode, masthead and current section remain visible. Repeat on first and last section, after reverse scrolling and after opening and dismissing the iPad keyboard. Include Back and direct URL entry. Zoom and rotation may cause an intentional reflow. Repeat the coordinate check after reflow.
5. Capture before, action and after from the same viewport. Retain the observed version and date, the tested commit, visibility, severity, steps, smallest fix, owner and independent recheck. Keep this finding open until the original route passes.

Source evidence in [Full check](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/c3c051dcac6c9db1b85337da6883324cb483e451/site/check/index.html) and [workspace CSS](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/c3c051dcac6c9db1b85337da6883324cb483e451/site/assets/check-workspace.css).

## Finding 02 · Five layouts looked like one

**Observed** in the first Health Check design chooser. All five thumbnails used Clay. The current chooser previews one palette per layout and offers an explicit single-theme comparison. Confirm all five starts have different palettes, test an override, switch away and come back. Verify the override and example survive. Test the shared link in a fresh session. The link contains no answers, file IDs or run history.

## Evidence and process


# What the SGit registers change in this review

Dinis Cruz’s [UX register](https://ux.sgit.ai/findings/) at v0.4.1 contains 63 findings and [19 principles](https://ux.sgit.ai/principles/). Each principle earns its place through a documented failure. The [influence register](https://influences.sgit.ai/register/index.html) at v0.4.0 catalogues 25 influences, classified by evidence as 15 traced, seven stated and three discovered. Its [seven-block format](https://influences.sgit.ai/format/index.html) turns a source and Dinis’s account of it into a principle, a versioned trace, missing work, acceptance questions and further reading.

## How to run the next round

Apply the [stranger test](https://ux.sgit.ai/method/) in a fresh 390 × 844 window and repeat it on iPad. Before scrolling, ask a first-time visitor to explain the task, intended user and next action. Watch their first tap. The six reviewers bring architecture, cataloguing, history, design, editing and journalism. Keep synthetic walkthroughs separate from observed user sessions.

The [Newsroom Design Lab](https://ux.sgit.ai/lab/) compares Broadsheet, Briefing and Your desk against a common 73-article snapshot. For our five approaches, freeze the same simulated case and compare the same moment, especially the decision before cleanup or sharing. Hold the theme fixed in that comparison.

| Reference | Acceptance test for these tools |
|---|---|
| [Design and the Jonathan Ive test](https://influences.sgit.ai/register/design/index.html) | Identify what became simpler and what the old version would cost the user. Record a subtraction in the PR. Remove folder-wide selection from the cleanup API itself. |
| [Bret Victor](https://influences.sgit.ai/register/bret-victor/index.html) | Change an answer selection. The reader preview and excluded count must update together. A log replay could reconstruct past states without repeating a write. |
| [Karl Popper](https://influences.sgit.ai/register/popper/index.html) | Have the negative control find the same probe ID. The conclusion must become inconclusive. An account mismatch must never count as isolation. |
| [UX-059](https://ux.sgit.ai/findings/UX-059.html) and [UX-060](https://ux.sgit.ai/findings/UX-060.html) | Give someone five seconds to predict what will change, what survives and whether they can undo it. Cancel and retry with an earlier same-name file present. |
| [Defaults](https://ux.sgit.ai/principles/#defaults-are-not-answers) and [work preservation](https://ux.sgit.ai/principles/#work-is-never-lost) | Label Sam’s answers as synthetic. Start a real questionnaire unanswered and a reader report empty. Changing a sales brief’s scope must retain typed notes. |
| [iPad focus](https://ux.sgit.ai/findings/UX-056.html) and [pilot contact](https://ux.sgit.ai/findings/UX-034.html) | Test reverse scrolling and keyboard dismissal on hardware. A buyer should find the contact route and know where draft text goes before opening mail. |

Use the [nine-index finding format](https://ux.sgit.ai/browse/). Record visibility separately from severity. Unintended removal can be silent and severe. Preserve the original evidence, track observation and recheck dates and versions separately, and only close with a passing retest. A local prototype is proposed remediation.

Source snapshots from [UX dev 6f54e67](https://github.com/SGit-AI/SGit-AI__Website__UX/tree/6f54e67597ef9cd6f4217260b91dda11b9c70214) and [Influences dev 4a61325](https://github.com/SGit-AI/SGit-AI__Website__Influences/tree/4a61325f6c6e4d402fbaa1c13b1ffa92cbbfdbb3). The applications above are recommendations for this review. The referenced cases concern their original products.
