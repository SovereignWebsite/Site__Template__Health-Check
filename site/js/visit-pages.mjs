// The two sets of entry documents have different CSPs. History cannot change
// the mode of an open page. No identity, reading or body selection goes in a URL.
import { shareOn } from './visit-config.mjs';
export const destinations = ['digital-me', 'review', 'history', 'sharing', 'my-data'];
export const examples = ['sam','alex','jo','1'];
export const entryName = (index, live) => (live ? '' : 'example-') + destinations[index];
export function destination(pathname, live) {
  const slug = (pathname || '').replace(/(?:index\.html)?\/?$/, '').split('/').pop();
  return destinations.findIndex((_, index) => slug === entryName(index, live));
}

const SHARING = destinations.indexOf('sharing');
const subscriptions = new WeakMap();
export function visitPages(doc, live, go) {
  const win = doc.defaultView;
  const named = () => destination(doc.location.pathname, live);
  // A site without sharing (config.sharing false, the family profile): the sharing page's address opens the first page,
  // never even a frame headed Sharing while the person's data loads; show() then moves the address to that page.
  const initial = () => { const tab = named(); return tab === SHARING && !shareOn ? 0 : tab; };
  const seed = !live && new URLSearchParams(doc.location.search).get('example');
  let first = true;
  // The ten destination pages are committed copies of the two shells (tools/visit-pages.mjs); a copy of a shell
  // without the marker keeps the two original pages only.
  const active = win?.history && doc.location.pathname && doc.documentElement?.dataset.visitPages === 'ready';
  if (active) {
    subscriptions.get(win)?.();
    const back = () => {
      const tab = initial();
      if (tab >= 0 || (!live && /\/visit\/$/.test(doc.location.pathname) &&
        ['#graph','#overview','#changes','#decisions','#check-in'].includes(doc.location.hash))) go(tab);
    };
    win.addEventListener('popstate', back);
    subscriptions.set(win, () => win.removeEventListener('popstate', back));
  }
  return { initial, show(index, name) {
    if (!active || index < 0 || !destinations[index]) return;
    doc.title = name + ' | ' + (live ? 'Health check' : 'Example health check');
    if (index === 0 && !live && /\/visit\/$/.test(doc.location.pathname) && doc.location.hash) return;
    if (named() === index) { first = false; return; }
    // Preserve the bookmarked rehearsal studies until a different page is selected.
    if (first && !live && (doc.location.hash || /[?&](?:story|bodyFirst|digitalMe)=/.test(doc.location.search))) {
      first = false;
      return;
    }
    const url = '../' + entryName(index, live) + '/' + (examples.includes(seed) ? '?example=' + seed : '');
    try { win.history[first ? 'replaceState' : 'pushState'](null, '', url); }
    catch { /* Browser history can be unavailable in an embedded preview. Navigation still works. */ }
    first = false;
  } };
}
