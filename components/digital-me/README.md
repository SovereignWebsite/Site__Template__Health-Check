# Digital Me

A reusable browser component for exploring selected self-reports across visits. Try the same question in five visualisations, or read the precise values in a table. The model, shaders, controls and themes are local. Only the standalone fictional example offers editing.

![Five views of eight fictional visits and the separate two-visit Health Check rehearsal](docs/views.jpg)

## Try it in under a minute

**In Health Check** use the [local rehearsal instructions](../../docs/digital-me/README.md#try-it-in-health-check) from this branch. The renderer is already bundled. Choose **Digital Me** in Review or History: it opens with every visit and question, and **Change selection** narrows them. Try changing Sleep duration from 0 to 8.5 hours between visits. [See the complete embedded screen](docs/health-check.jpg). On a narrow stage, scroll below the figure to read the comparison.

**On its own** build from this directory with Node 24 and npm.

```sh
npm ci
npm run build
```

Open `site/index.html` in a modern browser, including offline. No server or account is needed. The demo contains three synthetic datasets. Try the following in Body journal.

1. Select the left arm and choose **Edit example**. Change the reported intensity and watch the marker and reading update. Save the example and switch to Hologram.
2. In Timeline, compare Visit 8 with Visit 5. Visit 1 is a reported zero and Visit 4 is missing. The example includes relative labels from one week to two years. Steps represent visit order and have equal spacing.
3. Explore a topic in Living Graph or Observatory. Use the Display controls to switch between Full, Compact and Focus, or change the theme. The text table and controls work without a 3D pointer.
4. Switch to the Health Check example for a questionnaire without body locations. Reload to discard changes. Even the discussion prompts are fictional. There is no advice service, diagnosis or write-back.

## Embed the component

```js
import { mount } from './dist/digital-me.js'

const root = document.querySelector('#portrait')
root.dataset.dmTheme = 'Lagoon'
root.dataset.dmSize = 'Compact'
const dispose = mount(root, projection)
// On close, navigation or a change of selection
dispose()
```

Supply a [validated snapshot](docs/interface.md) in memory. The host owns selection and consent. The read-only entry point accepts only Health Check 1.0.0, containing a nonempty selection from 18 defined questions. Missing and withheld answers stay distinct. Human shape, facial expression and posture never change in response to an answer. No question implies a condition or an anatomical location.

The component uses a shadow root. Theme options are Midnight, Carbon, Clay, Lilac and Lagoon. WebGL 2 powers four scenes. Timeline and Text provide 2D alternatives. Optional immersive presentation needs a secure context, suitable permissions and a compatible WebXR device. The embedded frame receives no extra permissions.

## Build outputs and integration

| Output | Purpose |
| --- | --- |
| `dist/digital-me.js` | ES module with a single public export, `mount(root, projection)`. |
| `dist/digital-me-viewer.js` | Classic script exposing the same function in a separate realm. This exact file is checked in at [the host asset path](../../site/js/digital-me-viewer.js). |
| `site/index.html` | Self-contained editable demonstration with fictional data, local fonts and notices. Excluded from the Health Check site. |
| `dist/NOTICE.txt` | Third-party notices. The host uses system fonts and includes a [Three.js notice](../../site/assets/digital-me-THIRD-PARTY.txt). |

The [host shell](../../site/js/digital-me.mjs), [receiver](../../site/js/digital-me-receiver.js) and [selection contract](../../docs/digital-me/README.md) remain the integration boundary. The classic script is a local, self-contained bundle. No package installation is needed in the host build. The separate demo imports the same renderer with explicit extra fixtures. Its body map, sample dates and discussion tools are unavailable through the public mount.

## Reproduce the checks

Run in this directory after building. Install Playwright Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH` to a local executable. Set the two paths to the corresponding local Health Check checkout if the component has been extracted.

```sh
export DIGITAL_ME_HOST="$(cd ../.. && pwd)"
export DIGITAL_ME_CONTRACT="$DIGITAL_ME_HOST/docs/digital-me"
cmp dist/digital-me-viewer.js "$DIGITAL_ME_HOST/site/js/digital-me-viewer.js"
npm test
npm run browser
node tests/integration.cjs
node tests/sandbox.cjs
CHECK_PIXELS=1 node tests/accessibility.cjs
node tests/performance.cjs
```

Set `SHOTS` to a local directory when running the browser test to regenerate screenshots. The host has additional tests at its root. Use Python Playwright with a local Chromium installation for the second command.

```sh
node --test tests/*.test.mjs design/lab/*.test.cjs
AXE="$PWD/components/digital-me/node_modules/axe-core/axe.min.js" python3 tools/digital-me-browser.py
```

Review renderer source and locked dependencies before updating the host script. Compare the rebuilt bytes and inspect any new graphics or DOM literals before updating the [boundary test](../../tests/digital-me-boundary.test.mjs) and its SHA-256 pin. The test is a static regression check. The sandbox, content policy and browser rehearsal provide independent checks.

## Evidence and remaining work

- [Contract tests](docs/google-contract-check.md) and [interface details](docs/interface.md)
- [Human geometry](docs/geometry.md), [particle renderer](docs/portrait.md), [spatial views](docs/spatial.md) and [interaction guide](docs/controls.md)
- [Independent visual review](docs/visual-review.md), [accessibility review](docs/accessibility.md) and [rendering performance](docs/performance.md)

This is a fictional rehearsal. Verify tablet input and rendering on real hardware, test with assistive technology and check headset comfort before promotion. Selection, Google integration and any future changes to the contract belong to the host team. The source here is self-contained for review and future extraction through [the Factory request](https://github.com/SovereignWebsite/SovereignWebsite__IaC/pull/16).
