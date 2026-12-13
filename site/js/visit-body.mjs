// Mount Digital Me's body map in the visit page (Dinis, 13 Dec 2026: "the digital me needs to be visible all the
// time"). Beside the questions on a wide screen and as a strip that opens above them on a phone. The map file is
// read from this site; until it arrives, and on a page without the visit layout, show() does nothing.
// Entries for where it hurts are held here for the draft; a confirmed save writes them to their own spreadsheet
// (pain-store.mjs, Dinis 13 Dec 2026), never into the answers sheet, which keeps exactly its 18 answer columns.
import { bodyPanel } from './body-figure.mjs';
import { quickSet, adaptQuick } from './body-score.mjs';

// opts.answers() gives the draft's answers (kept when a pain goes); opts.onAdapt() runs when the quick check's added
// questions change (body-score.mjs adaptQuick).
export function mountBody(doc, questions, opts = {}) {
  let panel = null, pending = null, pains = [], areaIds = [], quick = null, map = null, added = [], line = null;
  const label = id => map?.areas.find(a => a.id === id)?.label ?? id;
  function adapt(previousPains) {
    if (!quick) return;
    const before = added;
    added = adaptQuick(quick, questions, map, pains, opts.answers?.() ?? {}, before);
    const gone = previousPains.find(p => !pains.includes(p));
    const entry = gone ?? pains.at(-1);
    if (line) {
      const fresh = added.filter(e => !before.some(b => b.q.id === e.q.id)).length;
      const dropped = before.filter(b => !added.some(e => e.q.id === b.q.id)).length;
      const n = gone ? dropped : fresh;
      const word = n === 1 ? ' question' : ' questions';
      line.textContent = !entry ? '' : gone ? (n ? 'Removed ' + n + word + ' about ' + label(entry.area) : '') :
        n ? 'Added ' + n + word + ' about ' + label(entry.area) :
          'The quick check already asks about ' + label(entry.area);
      line.hidden = !line.textContent;
    }
    opts.onAdapt?.();
  }
  const paper = doc.querySelector?.('.paper');
  const fetcher = doc.defaultView?.fetch;
  const api = {
    // saved: a saved check's entries for where it hurts, shown with its answers.
    show(answers, text, mine, saved) {
      pending = [answers, text, mine, saved];
      panel?.update(answers, text, mine, mine ? pains : saved);
    },
    get areaIds() { return areaIds; },
    // The quick check's questions (body-score.mjs quickSet), or null until the map has loaded.
    get quick() { return quick; },
    // The questions the quick check added for where it hurts, [{ q, area }], and the label of the area that added one.
    get added() { return added; },
    reason(id) { const e = added.find(x => x.q.id === id); return e ? label(e.area) : undefined; },
    reset() { pains = []; added = []; if (line) { line.textContent = ''; line.hidden = true; } panel?.reset(); },
    get pains() { return pains; },
  };
  if (!paper || !fetcher) return api;
  doc.getElementById('digital-me-body')?.remove();
  fetcher.call(doc.defaultView, new URL('../data/body-map.json', import.meta.url), { credentials: 'omit' })
    .then(r => r.ok ? r.json() : Promise.reject(Error('body map'))).then(loaded => {
      map = loaded;
      areaIds = map.areas.map(a => a.id);
      quick = quickSet(questions, map, 8);
      panel = bodyPanel(doc, { questions, map, onPains: list => { const was = pains; pains = list; adapt(was); } });
      line = doc.createElement('p');
      line.className = 'note adapt-line';
      line.setAttribute('role', 'status');
      line.hidden = true;
      panel.root.querySelector('.pain-box')?.after(line);
      panel.root.open = doc.defaultView.matchMedia?.('(min-width: 64rem)').matches ?? true;
      paper.prepend(panel.root);
      paper.classList.add('with-body');
      if (pending) panel.update(pending[0], pending[1], pending[2], pending[2] ? pains : pending[3]);
    }).catch(() => { /* The visit works without the body map. */ });
  return api;
}
