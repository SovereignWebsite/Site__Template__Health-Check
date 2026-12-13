// R4-01: the document pages' "On this page" list is a native <details>, closed in the HTML so a phone's first
// screen shows the text, not the list. Where the list sits beside the text (wider than 60rem, as in doc.css) it opens.
// Crossing that width (a turned phone, a resized window) sets it again. No storage, no network.
export const wide = '(min-width: 60.0625rem)';

export function foldToc(doc, media) {
  const fold = doc.querySelector('.toc details');
  if (!fold || !media) return () => {};
  const set = () => { fold.open = media.matches; };
  set();
  media.addEventListener?.('change', set);
  return () => media.removeEventListener?.('change', set);
}

if (typeof document !== 'undefined' && typeof matchMedia === 'function') foldToc(document, matchMedia(wide));
