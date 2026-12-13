export { selection } from './digital-me-selection.mjs';
export { project } from './digital-me-adapter.mjs';

// Static, trusted local assets only. The opaque origin cannot read the host DOM or storage.
// Never interpolate a question, answer, user-supplied string or projection in the document.
const shell = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'">
<meta name="referrer" content="no-referrer">
<title>Digital Me</title>
<link rel="stylesheet" href="../assets/digital-me-viewer.css">
</head><body><div class="dm-shell"><h1>Digital Me</h1><div id="portrait">Opening the local view…</div></div>
<script src="../js/digital-me-viewer.js"></script>
<script src="../js/digital-me-receiver.js"></script>
</body></html>`;

// The frame is not the page's main content, so its shell has no <main> landmark of its own (the host page has one).
// The viewer holds dozens of controls, so a keyboard user can pass it with one key: "Skip Digital Me" comes just
// before the frame and moves focus to the first control after it (round 1, R1-08). Insert `view`, not `frame`.
const FOCUSABLE = 'a[href], button, input, select, textarea, iframe, [tabindex]:not([tabindex="-1"])';

export function portrait(doc, snapshot) {
  const view = doc.createElement('div');
  view.className = 'dm-view';
  const skip = doc.createElement('button');
  skip.setAttribute('type', 'button');
  skip.className = 'dm-skip secondary';
  skip.textContent = 'Skip Digital Me';
  const end = doc.createElement('span');
  end.className = 'dm-end';
  end.setAttribute('tabindex', '-1');
  end.textContent = 'End of Digital Me';
  skip.addEventListener('click', () => {
    const after = [...doc.querySelectorAll(FOCUSABLE)].find(el => !view.contains(el) &&
      view.compareDocumentPosition(el) & 4 && !el.closest('[inert], [hidden]') && el.getClientRects().length);
    (after ?? end).focus();
  });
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
    view.remove();
  }
  view.append(skip, frame, end);
  doc.defaultView.addEventListener('pagehide', dispose);
  return { view, frame, dispose };
}
