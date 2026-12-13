// Adapter for a trusted, separate classic-script realm such as the host sandbox.
import {mount} from './index.js'
globalThis.mount=mount
