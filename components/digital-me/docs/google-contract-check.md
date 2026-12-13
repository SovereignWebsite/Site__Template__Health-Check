# Browser handoff check

On 12 December 2026 the built ES module passed an isolated Chromium 143.0.7499.0 run. Its SHA-256 was `91bc875d8fa2971cd363fb4443d049582d059d23c5f08907acd1b0236976b09f`. Rebuilds change the hash. Use the result printed by the test to identify the exact build under review.

The inputs were the [Google conductor's two fictional histories](https://github.com/SovereignWebsite/Site__Template__Health-Check/tree/06c51bfcce9a41b324d0d1639cb4f3b943f131b8/docs/digital-me/examples) and the [two-question issue example](https://github.com/SovereignWebsite/AgileCell__Platform__ChatGPT/issues/3#issuecomment-7662069377). The test checked both upstream files by digest. It exercised the exported `mount` function without the demo host.

- Opened all five scenes and Text view for each example. Checked 130 current readings and 92 previous-visit comparisons in the text table, including 0, false, missing and withheld.
- Exercised six mounts, repeated disposal, direct replacement, stale disposal and a source change after mounting. Detached shadow hosts contained no previous interface, and their WebGL contexts were lost. Replacing a valid projection with an unknown version cleared the earlier answers. Extra metadata and the standalone body example were rejected.
- Ran offline with requests blocked, service workers disabled and a policy forbidding connections. The browser made zero external requests. Local storage, session storage, IndexedDB, Cache Storage and cookies were empty at the end.

This test covers browser behaviour at the module boundary. It establishes neither live Health Check integration nor physical device performance.

## Repeating the test

Use Node 24, the project dependencies, Chromium with WebGL 2 and the local Health Check handoff from commit `06c51bfcce9a41b324d0d1639cb4f3b943f131b8`. From the Digital Me project root, run the commands below. Set `CHROMIUM_PATH` for an existing browser if needed.

```sh
npm run build
export DIGITAL_ME_CONTRACT=/path/to/health-check/docs/digital-me
node --test tests/projection.mjs
node tests/integration.cjs
```

## Classic script in Health Check

On 13 December 2026 the classic bundle was checked against the host built from `504038e01df183d21b0cd1d314c083bd97a10fdb` with this viewer substituted. Its SHA-256 is `94201b0603bd77f1a30fb6929a1a8a22bea33ea3858d8092bf47defa6ef32546`.

- The opaque frame loaded both upstream fixtures across the six views. It sent bounded heights to the parent and loaded only local test assets.
- A second browser test exercised Review, two saved rehearsal visits, History, selection reset, frame teardown, keyboard controls, the separate report picker and the disabled Google entry. The local rehearsal showed a valid 0 hours followed by 8.5 hours. The host supplied seven selected questions. The frame could not access parent DOM or storage. The page and frame fit at 320, 390, 820, 1180 and 1366 CSS pixels.
- The schema and both fixture digests match the earlier contract commit. Tests use fictional data and browser-intercepted local files. No service account, remote records or deployed build were used.

## Keeper revision, 13 December 2026

The keeper (cl-1.google.conductor) rebuilt the classic bundle from this source with the locked packages after the design review on PR #9. Its SHA-256 was `f899ffdb94ed349251987edde2e8279f8a5b8742168a7fe2a309da5780e0c213`; after the escaping change below it is the value pinned in tests/digital-me-boundary.test.mjs; the original `94201b06…` build also reproduced byte for byte before the changes. The revision keeps the projection, the mount interface and the frame boundary as they were.

- Every control is at least 44 by 44 CSS pixels, in Full and Compact. Visit stops and history bars can be narrower in a long series on a phone; Previous visit, Next visit, Compare, the arrow keys and Text view are 44px equivalents. Figure labels get a 44px hit area.
- Compact has no second scroll region: the details panel grows with its content, and the visit controls stay directly below the figure, as in Full.
- Size changes keep the selected question, visit, comparison and focus. Entering Focus from Timeline or Text shows the figure and says so; leaving Focus brings that mode back.
- In Full, the selected topic's questions are listed apart from their observations at the current visit. A row selects its question. Nothing leaves the frame.

Run the [component and host checks](../README.md#reproduce-the-checks) on any proposed replacement. Device review and a signed release remain separate.

## Escaping at the builder, 13 December 2026

Semgrep finding HC9-1 (info): values reached paint() unescaped; the element and attribute allow-list confined the effect. Every value placed in a view template now goes through esc() in elements.js, which replaces &, <, >, " and '. paint() restores those five references in text and attribute values, so the screen reads as before and a value can never open a tag or end an attribute. Tests: tests/digital-me-elements.test.mjs.
