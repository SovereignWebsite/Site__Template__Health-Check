# Digital Human and Hologram

Both views use the same locally generated [neutral sculpture](geometry.md). The figure is an illustration. Its shape, light, posture and particle colours stay independent of the answers. The application adds body markers separately, only for the explicit fictional body-map example.

## What moves and what it means

Each section has an orbital marker. The ring shows the fraction of the selected questions in that section that have a value. Zero and false count as supplied. Missing and withheld stay separate in the text view. The larger ring marks the current section.

In Hologram, the length of each coloured trail also follows that section’s completion. An empty section has no trail. The moving light across the sculpture is decorative. No questionnaire value drives its position or intensity. The solid and particle views support the same navigation with motion stopped.

## Rendering

The `portrait` function in `site/viewer/portrait.js` returns a Three.js group, local anchor positions and an animation callback. The host controls the clock, camera, WebGL context and resource disposal. No network, image, font or texture lookup occurs in this module. Y points up and the front faces positive Z. The model extends from −1 at the soles to +1 at the crown.

Digital Human uses a pearl finish with camera-relative lighting. Hologram combines a translucent contour surface with 22,000 particles sampled by triangle area. A deterministic sequence keeps the sampling stable between visits. The shaders move the particles and trails with one time uniform. No particle positions are reallocated on each frame. Replacing a view creates new geometry and materials, so the host must dispose of the old group first.

## Measured scene complexity

These are single-frame `renderer.info.render` counters in headless Chromium using WebGL 2 with SwiftShader, Three.js 0.180.0, an 860 × 800 viewport and one eye. The tests used a full completion ratio for each visible topic. The table excludes HTML, the host’s body pins and any other scene objects.

| View | Topic markers | Draw calls | Triangles | Points | Line segments |
| --- | ---: | ---: | ---: | ---: | ---: |
| Digital Human | 0 | 4 | 26,902 | 390 | 1,250 |
| Digital Human | 5 | 14 | 26,912 | 390 | 1,260 |
| Digital Human | 6 | 16 | 26,914 | 390 | 1,262 |
| Hologram | 0 | 5 | 26,902 | 22,890 | 1,250 |
| Hologram | 5 | 16 | 26,912 | 24,510 | 1,260 |
| Hologram | 6 | 18 | 26,914 | 24,834 | 1,262 |

To reproduce, render the returned group alone with a perspective camera at (0, 0, 4), vertical field of view 35.36°, and inspect those counters immediately after a render. Set `showAnchors: false` for the zero-marker cases. Each marker adds a two-triangle billboard and a two-segment leader. Hologram batches all trails in one additional draw with up to 324 points per section.

These counts describe geometry and draw work. Real frame time depends on pixel density, translucent overdraw, device cooling and stereo rendering. Check iPad Safari and the target headset separately, including zoomed views, orientation changes and repeated switching between visits.
