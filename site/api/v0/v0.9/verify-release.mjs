// Pin the whole G17 release. Do not import the visit (and therefore G17)
// until the approved manifest and each of its twelve files have passed.
//
// Why the rehearsal and the example download every file, gmail.mjs and identity.mjs included (round 1, R1-12):
// they run the same GoogleStore (store.mjs) as the Google visit, against simulated Google services held in page
// memory, and store.mjs imports G17's index.mjs, which statically imports every G17 module. So the browser loads
// all nine modules on every visit route, and each must pass its SHA-384 check before anything is imported:
// verifying only the modules the site calls would let an unpinned file into the module graph. The files come from
// this site, not from Google, and the rehearsal makes no Google calls. Loading gmail.mjs sends nothing: no page
// calls createGmail or asks for a Gmail scope.
const root = new URL('./g17/v0.11.0/', import.meta.url);
const pin = 'c029d0f1f454f5e01cc9587c67624791a80a8caa2195e43f5d05532b7693d777'; // G17 v0.11.0's manifest.json
const failure = () => { throw Error('Could not verify the Google library.'); };

export async function verifyRelease(read = globalThis.fetch) {
  async function bytes(name) {
    const response = await read(new URL(name, root), { cache: 'no-cache', redirect: 'error', credentials: 'omit' });
    if (!response.ok) failure();
    return response.arrayBuffer();
  }
  const manifest = await bytes('manifest.json');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', manifest));
  if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== pin) failure();
  const { files } = JSON.parse(new TextDecoder().decode(manifest));
  await Promise.all(files.map(async file => {
    const data = await bytes(file.path);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-384', data));
    if (data.byteLength !== file.size || 'sha384-' + btoa(String.fromCharCode(...hash)) !== file.integrity) failure();
  }));
  return files;
}

// Bind the browser's module map to the same digests on supporting browsers.
// Preload dependencies first so the parent cannot fetch an unpinned child.
export async function preloadRelease(doc, files) {
  if (!doc.createElement('link').relList?.supports?.('modulepreload')) return;
  for (const name of ['errors', 'keystore', 'appdata', 'tabseal', 'token', 'sheets', 'gmail', 'identity', 'index']) {
    const { path, integrity } = files.find(file => file.path === name + '.mjs');
    await new Promise((resolve, reject) => {
      const link = doc.createElement('link');
      link.rel = 'modulepreload';
      link.integrity = integrity;
      link.href = new URL(path, root).href;
      link.onload = resolve;
      link.onerror = reject;
      doc.head.append(link);
    });
  }
}
