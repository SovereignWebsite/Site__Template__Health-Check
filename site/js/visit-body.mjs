// Mount Digital Me's body map in the visit page (Dinis, 13 Dec 2026: "the digital me needs to be visible all the
// time"). Beside the questions on a wide screen and as a strip that opens above them on a phone. The map file is
// read from this site; until it arrives, and on a page without the visit layout, show() does nothing.
// Entries for where it hurts are held here for the draft; a confirmed save writes them to their own spreadsheet
// (pain-store.mjs, Dinis 13 Dec 2026), never into the answers sheet, which keeps exactly its 18 answer columns.
import { bodyPanel } from './body-figure.mjs';

export function mountBody(doc, questions) {
  let panel = null, pending = null, pains = [], areaIds = [];
  const paper = doc.querySelector?.('.paper');
  const fetcher = doc.defaultView?.fetch;
  const api = {
    // saved: a saved check's entries for where it hurts, shown with its answers.
    show(answers, text, mine, saved) {
      pending = [answers, text, mine, saved];
      panel?.update(answers, text, mine, mine ? pains : saved);
    },
    get areaIds() { return areaIds; },
    reset() { pains = []; panel?.reset(); },
    get pains() { return pains; },
  };
  if (!paper || !fetcher) return api;
  doc.getElementById('digital-me-body')?.remove();
  fetcher.call(doc.defaultView, new URL('../data/body-map.json', import.meta.url), { credentials: 'omit' })
    .then(r => r.ok ? r.json() : Promise.reject(Error('body map'))).then(map => {
      areaIds = map.areas.map(a => a.id);
      panel = bodyPanel(doc, { questions, map, onPains: list => { pains = list; } });
      panel.root.open = doc.defaultView.matchMedia?.('(min-width: 64rem)').matches ?? true;
      paper.prepend(panel.root);
      paper.classList.add('with-body');
      if (pending) panel.update(pending[0], pending[1], pending[2], pending[2] ? pains : pending[3]);
    }).catch(() => { /* The visit works without the body map. */ });
  return api;
}
