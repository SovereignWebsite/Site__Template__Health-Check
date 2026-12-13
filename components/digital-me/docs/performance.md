# Rendering assessment

This first iteration is suitable for a fictional demonstration and technical review. A physical iPad and headset still need to demonstrate sustained interaction, legible labels, acceptable heat and reliable recovery. The most useful next optimisation is to retain geometry and shader programs between visits. The current stage rebuilds a scene on a data change even when only one answer has changed.

## Reproduce the measurements

Use an existing dependency installation from the locked package, Playwright and a Chromium executable. From the project root, run the following command.

```sh
CHROMIUM_PATH=/path/to/chromium node tests/performance.cjs
```

Without the environment variable, Playwright chooses its installed Chromium. The test bundles the stage modules in memory, launches Chromium using SwiftShader and opens offline pages with service workers blocked. It aborts and fails any browser request. No benchmark code runs inside the shipped app. The output is JSON. To run more warm camera changes, set `PERF_SAMPLES` to a value between 3 and 300. The default is 12.

The fixture is `site/examples/body.json` in Midnight. It has eight fictional visits, 20 fields and six sections. The test selects the left arm at Visit 8. Human and Hologram include the explicit body markers. The two spatial scenes include every section. See [the separate topic-only comparison](portrait.md) for the cost of completion rings and trails.

The test renders a stage in isolation. It excludes page delivery, surrounding application controls and fonts. Both profiles run the same desktop Chromium software renderer. The tablet profile changes viewport and pixel density only.

| Profile | Viewport | Stage in CSS pixels | Requested pixel ratio | Drawing buffer |
| --- | --- | --- | ---: | --- |
| Desktop | 1440 × 900 | 880 × 680 | 1 | 880 × 680 |
| Tablet-sized | 820 × 1180 | 760 × 640 | 2 | 1330 × 1120 |

The ordinary view caps the pixel ratio at 1.75 and the drawing buffer at 1.6 million pixels. The larger test buffer holds 1,489,600 pixels. One four-byte colour surface at that size takes 5.68 MiB. Depth, optional multisampling, additional buffers, geometry data and compositor allocations are extra.

## Measured work per frame

Chromium 143.0.7499.0, WebGL 2, Three.js 0.180.0, SwiftShader, 12 December 2026. The front-facing counts matched at both sizes.

| Scene | Draw calls | Triangles | Points | Line segments |
| --- | ---: | ---: | ---: | ---: |
| Digital Human | 13 | 28,966 | 390 | 1,250 |
| Hologram | 14 | 28,966 | 22,890 | 1,250 |
| Living Graph | 35 | 48,126 | 0 | 6,600 |
| Observatory | 34 | 53,342 | 0 | 9,463 |

The graph and observatory use batched triangles for glows and dust. Zero point primitives in those rows is expected. The most expensive view in this run was the Observatory. Its translucent effects cover much more of the screen than the body markers. Profile those effects and render scale first if it feels slow on a tablet.

The benchmark includes regression guards for this fixture. It allows up to 45 calls, 65,000 triangles, 26,000 points and 12,000 line segments in the initial pose per mode. These are proposed project budgets with room for small additions. A device can still miss its frame deadline below every limit.

## Timing

Each stage starts once per profile. Each view receives two warm-up camera turns followed by 12 alternating turns of 0.025 radians with decorative motion off. **Submit** measures the median CPU time between scene callbacks. **Readback** includes that work plus a blocking read of one pixel, forcing an observable result from SwiftShader. The shipped renderer never performs this timing read. **Swap** is the median synchronous scene update for four visit changes, excluding drawing. **First** is a single observation from scene entry through the initial measured draw, including scheduling and the sync read. Figures are milliseconds.

| Profile | View | First | Submit | Readback | Swap |
| --- | --- | ---: | ---: | ---: | ---: |
| Desktop | Digital Human | 396 | 0.6 | 31.9 | 7.7 |
| Desktop | Hologram | 348 | 0.7 | 40.9 | 16.2 |
| Desktop | Living Graph | 230 | 0.6 | 40.6 | 17.3 |
| Desktop | Observatory | 469 | 0.7 | 112.9 | 24.2 |
| Tablet-sized | Digital Human | 498 | 0.6 | 43.8 | 11.2 |
| Tablet-sized | Hologram | 487 | 0.5 | 71.0 | 13.9 |
| Tablet-sized | Living Graph | 209 | 0.6 | 61.2 | 15.3 |
| Tablet-sized | Observatory | 519 | 0.8 | 208.4 | 34.9 |

Initial context creation took another 26 ms and 22 ms respectively. These measurements depend on the shared machine, shader cache and test order. A blocking software readback has very different scheduling from interactive hardware rendering. Do not convert these figures to device frame rates.

## Timeline and cleanup

The Timeline uses ordinary 2D canvases and an SVG overlay. The eight thumbnails together require 3,670,016 bytes of raw RGBA pixels, excluding cached lighting, intermediate images and browser overhead. Initial construction and forced layout took 60 ms on desktop and 61 ms at tablet size. Median reconstruction across twelve changes took 12.6 ms and 12.8 ms respectively. Those timings exclude presentation.

A separate test repeated the fictional answers to form 260 ordered visits. Visit labels carry no dates or assumed spacing. At both ends of the strip, 10 thumbnails retained non-zero canvases on desktop and 9 at tablet size. The other canvases shrank to zero. The test switched from the last visit to the first by scrolling, then checked that the opposite end released its pixels. Initial layout still took 188 ms and 92 ms respectively, because the page creates an element for every visit. To support large histories, keep a sliding window of visit controls with explicit first, last and keyboard navigation.

All four WebGL scenes passed the following checks at both sizes.

- With decorative motion off, the scene stayed idle over five animation callbacks.
- Resetting the camera during pause submitted no draw. Resuming submitted a fresh frame.
- Two cycles from Visit 8 to Visit 1 and back restored the same counts of geometries, textures and shader programs.
- After disposal Three.js reported zero active textures and geometries. The stage had no remaining children or subsequent draws during the check. Each timeline also removed its own content.
- The browser recorded no network requests, page exceptions, WebGL errors or console errors.

These are short resource checks. A longer device test should check retained heap, graphics memory, battery use and context recovery.

## Proposed release checks

1. **Reduce churn first.** Keep a single stage per mounted 3D viewer. Reuse mannequin buffers, particle positions and shader programs across visit changes within a mount. Update only pins, completion marks and labels. Coalesce frequent input updates to a single animation callback. Dispose of each resource at the end of the mount and retain no snapshots.
2. **Test physical devices.** On at least one older supported iPad and a current iPad, use Safari in both orientations. Record camera motion, pin taps, pinch gestures, long visits and repeated mode switches over ten minutes. Target a 95th percentile frame interval under 33.4 ms during camera motion and a selected answer visible within 100 ms. Measure the whole experience without synchronous readback.
3. **Reduce decorative work if needed.** Try pixel ratio 1 first, then a lower-density particle and star field. Protect marker selection, raw values and text mode throughout. Test switching apps, returning after a screen lock and losing the graphics context.
4. **Review VR separately.** Capture actual stereo frame timing and controller response on a headset. Use its negotiated refresh deadline, including compositor headroom. Measure misses and test repeated entry, exit and interrupted permissions. A successful single-eye render is insufficient evidence of VR comfort.
