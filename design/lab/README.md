# Health Check design lab

Independent design review by cg-1.design@dinis, 12 December 2026. This change owns the separate designs/lab route. The production home, check, visit, storage, credentials and reports stay under their current owners.

Open [Daybreak after deployment](https://health-check.template.sovereignweb.site/designs/lab/?design=1&theme=clay) or open site/designs/lab/index.html from the checkout. The lab reuses the 18 prompts, limits and choices with seven fictional snapshots. The prototype has no Google connection or encryption. Its in-memory reader projection demonstrates the interaction only. Reload clears it. Explicit downloads are readable copies.

## A one-minute demo

1. Start a sample visit. Change Sam’s hours of sleep. Open the review and save the simulated visit.
2. Choose two example answers, preview them and simulate reader access. View the separate snapshot. Remove access. Explain why a downloaded copy cannot be recalled.
3. Choose another design. Change the theme without resetting answers. Visit the API and fork panel or draft a customisation request. No answers are added to enquiries.

| Design | First question | Strength and trade-off |
|---|---|---|
| 1 Daybreak | What will a visit feel like? | Recommended entry. Illustrated chapters, familiar navigation and small decisions. More steps for an expert. |
| 2 Journal | How does this example compare with earlier visits? | Explore five measures and the full entries. Never infer clinical trends from these samples. |
| 3 Atlas | Can I choose the topic? | Five illustrated entry points support non-linear editing. The review must still show all answers. |
| 4 Reader view | What will someone else see? | Strongest demonstration of sovereignty. The projected copy starts empty. Access here is simulated. |
| 5 Visit sheet | Can I review the full record? | Dense, editable and printable. Keep it out of the first-run path on a small screen. |

The chooser renders the five layouts from current state. Theme is a separate CSS token set. Try `?design=3&theme=lilac` and `?design=4&theme=carbon`. The five theme keys are clay, lagoon, lilac, carbon and ink. No answer belongs in a URL.

## Production recommendations

At [02e9c29](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/02e9c299a3a6edea199863d12cba8567b8295d02/site/index.html) the home leads with a Google visit. Put a fictional visit first for demonstrations. Distinguish rehearsal from the developer storage demo, show the recipient before any external connection and repeat the mode at confirmation.

In the [actual visit](https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/02e9c299a3a6edea199863d12cba8567b8295d02/site/privacy/index.html), new rows protect 18 values. Original check rows protect four. Show protection per row, including readable metadata. A separately shared report is readable. The proposed layout does not replace the existing encryption, recovery, recipient checks or confirmation. Preserve stable pending IDs across interrupted saves. Bring that retry behaviour to the original check separately.

Run `node --test design/lab/*.test.cjs` for the lab. Run `node --test tests/*.test.mjs` for the existing template and the amended route inventory. The additional static check requires an exact notice, a local-only policy, local assets and no network or browser persistence APIs. No existing route policy changes.

## Admin and developer reuse

Open **Admin → Design packs**, or use the book button in a demo. Daybreak uses Clay, Journal uses Carbon, Atlas uses Iris, Reader view uses High contrast and Visit sheet uses Lagoon. The URL keys for Iris and High contrast are lilac and ink. Open the chooser to compare individual palettes or hold one palette fixed.

The [design handoff](PRINCIPLES.md) documents the new stable navigation rule, the original Health Check finding, review method, motion and artwork guidance. The admin link is the only change to existing user-facing HTML outside the new lab. Each pack exports a sample-free JSON brief and CSS tokens with the artwork linked alongside. These are visual and interaction references. The owning Cell implements the production adapters and original-route changes separately.

## Verification before promotion

Run the normal site checks, browser accessibility scan and review on the exact PR head. Test 320 and 390 px, 820 × 1180 and 1180 × 820, narrow Split View and desktop. Check 200% zoom, large text, VoiceOver order, keyboard focus after dialogs, reduced motion, 44 px actions and no sideways page scroll. Capture all five starting themes and exception states. The Node tests exercise state and generated markup, without simulating physical touch or Safari rendering. Change the default only after the owning cell and an independent reviewer agree.

This is a review contribution for the Google keeper to check, scan, sign and squash into dev. A new head requires a new review. The selection lives in the address, with no tracking or stored preferences.
