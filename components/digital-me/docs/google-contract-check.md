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

Run the [component and host checks](../README.md#reproduce-the-checks) on any proposed replacement. Device review and a signed release remain separate.
