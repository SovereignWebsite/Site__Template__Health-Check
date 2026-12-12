export { selection } from './digital-me-selection.mjs';
export { project } from './digital-me-adapter.mjs';

// Static, trusted local assets only. The opaque origin cannot read the host DOM or storage.
// Never interpolate a question, answer, user-supplied string or projection in the document.
const shell = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'">
<meta name="referrer" content="no-referrer">
<title>Digital Me</title>
<link rel="stylesheet" href="../assets/digital-me-viewer.css">
</head><body><main><h1>Digital Me</h1><div id="portrait">Opening the local view…</div></main>
<script src="../js/digital-me-viewer.js"></script>
<script src="../js/digital-me-receiver.js"></script>
</body></html>`;

export function portrait(doc, snapshot) {
  const frame = doc.createElement('iframe');
  frame.className = 'dm-frame';
  frame.title = 'Digital Me · selected answers';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = shell;
  const { port1, port2 } = new MessageChannel();
  // An opaque origin requires '*'. Transfer only an empty, single-use channel.
  frame.addEventListener('load', () => {
    if (frame.isConnected) frame.contentWindow.postMessage('digital-me', '*', [port2]);
  }, { once: true });
  port1.onmessage = ({ data }) => {
    if (!frame.isConnected) return;
    if (data === 'ready' && snapshot) {
      port1.postMessage(snapshot);
      snapshot = null;
    } else if (Number.isInteger(data) && data > 0 && data <= 12000) {
      frame.height = String(data);
    }
  };
  function dispose() {
    doc.defaultView.removeEventListener('pagehide', dispose);
    port1.close();
    frame.remove();
  }
  doc.defaultView.addEventListener('pagehide', dispose);
  return { frame, dispose };
}
