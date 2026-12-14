// Agent access (plan item B6) on My data: the parts of the page that are not the visit's flow. A grant drawn as a QR
// code (the API's own encoder, nothing from another host), the full fingerprint in groups of four for the person to
// compare with what the agent shows, and a camera scan where the browser has BarcodeDetector (otherwise paste only).
import { loadQr } from './api.mjs';

const SVG = 'http://www.w3.org/2000/svg';

// The whole 64-character fingerprint in sixteen groups of four.
export const fullFingerprint = (fp) => (typeof fp === 'string' && /^[0-9a-f]{64}$/.test(fp) ? fp.match(/.{4}/g).join(' ') : '');

// An SVG of the QR code for text, with a four module quiet zone, drawn dark on light whatever the page's theme. The
// encoder (qr.mjs) is loaded here, on first use, never at page load (config.agentAccess, v0.5).
export async function qrFigure(doc, text, label) {
  const { qrEncode, qrSvgPath } = await loadQr();
  const qr = qrEncode(text);
  const n = qr.size + 8;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `-4 -4 ${n} ${n}`);
  svg.setAttribute('class', 'agent-qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const bg = doc.createElementNS(SVG, 'rect');
  for (const [k, v] of Object.entries({ x: -4, y: -4, width: n, height: n, fill: '#fff' })) bg.setAttribute(k, String(v));
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', qrSvgPath(qr));
  path.setAttribute('fill', '#000');
  svg.append(bg, path);
  return { svg, version: qr.version };
}

// True when this browser can read a QR code from the camera here.
export function canScan(win = globalThis) {
  return typeof win.BarcodeDetector === 'function' && typeof win.navigator?.mediaDevices?.getUserMedia === 'function';
}
// Read one QR code from the camera into video; resolves with its text, or null when stopped. stop() ends it early.
export function scanQr(win, video) {
  let stream = null, stopped = false, timer = null, finish;
  const done = new Promise((ok) => { finish = ok; });
  const stop = (value = null) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    finish(value);
  };
  (async () => {
    try {
      const detector = new win.BarcodeDetector({ formats: ['qr_code'] });
      stream = await win.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (stopped) return stop();
      video.srcObject = stream;
      await video.play();
      const look = async () => {
        if (stopped) return;
        try {
          const found = await detector.detect(video);
          if (found[0]?.rawValue) return stop(found[0].rawValue);
        } catch { /* try again */ }
        timer = setTimeout(look, 300);
      };
      look();
    } catch { stop(); }
  })();
  return { done, stop: () => stop() };
}
