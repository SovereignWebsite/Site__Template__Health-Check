// Mount Digital Me's body map in the visit page (Dinis, 13 Dec 2026: "the digital me needs to be visible all the
// time"). Beside the questions on a wide screen and as a strip that opens above them on a phone. The map file is
// read from this site; until it arrives, and on a page without the visit layout, show() does nothing.
// Pains entered here stay in this tab's memory for the visit: the saved check keeps exactly its 18 answers, because
// the Drive store and its sheet take the 18 question columns only (adding a key would change what is written).
import { bodyPanel } from './body-figure.mjs';

export function mountBody(doc, questions) {
  let panel = null, pending = null, pains = [];
  const paper = doc.querySelector?.('.paper');
  const fetcher = doc.defaultView?.fetch;
  const api = {
    show(answers, text, mine) {
      pending = [answers, text, mine];
      panel?.update(answers, text, mine, pains);
    },
    reset() { pains = []; panel?.reset(); },
    get pains() { return pains; },
  };
  if (!paper || !fetcher) return api;
  doc.getElementById('digital-me-body')?.remove();
  fetcher.call(doc.defaultView, new URL('../data/body-map.json', import.meta.url), { credentials: 'omit' })
    .then(r => r.ok ? r.json() : Promise.reject(Error('body map'))).then(map => {
      panel = bodyPanel(doc, { questions, map, onPains: list => { pains = list; } });
      panel.root.open = doc.defaultView.matchMedia?.('(min-width: 64rem)').matches ?? true;
      paper.prepend(panel.root);
      paper.classList.add('with-body');
      if (pending) panel.update(pending[0], pending[1], pending[2], pains);
    }).catch(() => { /* The visit works without the body map. */ });
  return api;
}
