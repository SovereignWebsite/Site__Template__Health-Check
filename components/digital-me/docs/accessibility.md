# Accessibility review

Local rehearsal on 12 December 2026 using the standalone fictional Body journal, Chromium 143.0.7499.0, Playwright 1.56.1 and axe-core 4.10.3. The browser used software WebGL. No personal records or remote services were involved.

## Reading and operating the viewer

- Text view exposes the full question, selected answer and available comparison in a table. Visit numbers describe order only. Missing and Withheld stay separate from zero and No.
- Use the dimension buttons and question selector to reach an answer without selecting a point in 3D. The selected question and visit stay available across views.
- Focus the 3D canvas, then use arrows to rotate, Shift and arrows to pan, plus or minus to zoom and Home to reset. Tab leaves the canvas.
- In Timeline or the visit controls, left and right arrows move one visit. Home and End select the first and last visits.
- Controls are at least 44 by 44 CSS pixels in Full and Compact. Visit stops and history bars can be narrower in a long series; Previous and Next visit, Compare, the arrow keys and Text view reach the same visits.
- Layout changes keep the selected question, visit and mode. Focus shows the figure; leaving it restores Timeline or Text and the status line says so.
- Ambient motion begins still. Visit playback is optional. The Help and Display dialogs support Escape and return focus to their opener in the default layout.

## Reproduce the checks

Run from the project root after installing the pinned packages and Chromium. Set `CHROMIUM_PATH` if using a separate browser executable. The second test invocation adds sampling of actual backgrounds and runs all five themes at both audit widths.

```sh
npm run build
node tests/accessibility.cjs
CHECK_PIXELS=1 node tests/accessibility.cjs
```

| Full local run | Result |
| --- | --- |
| Six views, including Text, in five palettes at 390 and 1366 CSS pixels, plus the Help and Display dialogs | 62 axe scans with no reported violations. All scans required further contrast review. |
| Component and document width at 320, 390, 683, 768 and 1366 CSS pixels | 80 checks without horizontal page overflow. The timeline intentionally scrolls inside its own strip. |
| Solid foreground and background pairs | 100 checks. Lowest ratio 5.55 to 1. |
| Text over rendered backgrounds | 3,610 text runs sampled across 60 views. Lowest observed ratio 4.75 to 1. |
| Text against the fictional fixture | All 20 answers for each of eight visits matched, including prior-visit comparisons where available. |
| Keyboard navigation and motion | Passed camera turn, zoom and reset, leaving the canvas, modal focus, repeated timeline navigation and a still hologram under reduced motion. |

The optional contrast check hides text paint in a temporary screenshot, samples up to six backing pixels per visible text rectangle and compares the computed foreground with those samples. The screenshot stays in memory. This supplements axe where gradients, transparency or WebGL prevent automatic evaluation. It cannot cover every frame, browser-native control, arbitrary camera pose or interaction state. The solid-colour test and sampled check cover different surfaces.

The review found a skipped heading level in Timeline, focus jumping to the first visit on repeated arrow presses and low contrast over the light Observatory canvas. The revised build passed the corresponding regression tests. A separate Tab traversal reached 52 controls in the default desktop view. Chromium accepted a simulated 2× pinch, and Text retained 20 rows in forced colours at 390 CSS pixels.

## Before wider use

Test the exact deployed revision on iPad with VoiceOver, Safari zoom and external keyboard, and on a desktop screen reader. Check focus after switching layouts when the original settings button disappears. Inspect overlapping markers, non-text contrast, forced colours, long translated labels, large text and controller reach in a physical headset. Keep the two-dimensional alternatives available. These results describe the tested browser and states only. Accessibility sign-off remains open.
