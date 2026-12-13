import {create} from './viewer.js'
// Synchronous, read-only entry point. The returned function owns all teardown.
export function mount(root, projection) { return create(root,projection) }
