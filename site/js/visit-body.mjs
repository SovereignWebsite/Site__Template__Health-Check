// Mount Digital Me's body map in the visit page (Dinis, 13 Dec 2026: "the digital me needs to be visible all the
// time"). Beside the questions on a wide screen and as a strip that opens above them on a phone. The map file is
// read from this site; until it arrives, and on a page without the visit layout, show() does nothing.
// Entries for where it hurts are held here for the draft; a confirmed save writes them to their own spreadsheet
// (pain-store.mjs, Dinis 13 Dec 2026), never into the answers sheet, which keeps exactly its 18 answer columns.
import { bodyPanel } from './body-figure.mjs';
import { quickSet, adaptQuick, BODY_MAP_URL } from './api.mjs';

// The line under the pain form after a change (R8-02): what the change did to the quick check, in words that are true
// for that entry. Nothing added: say what already asks about the area, or that nothing does.
//   change: { entry, gone, n } with n the questions added (or, for a removal, dropped);
//   covers(area): 'quick' when the quick check's own questions reach the area, the label of the earlier entry whose
//   added questions reach it, or '' when no question in this check is linked to it.
export function adaptNote({ entry, gone, n }, areaLabel, covers) {
  if (!entry) return '';
  const word = n === 1 ? ' question' : ' questions';
  if (gone) return n ? 'Removed ' + n + word + ' about ' + areaLabel : '';
  if (n) return 'Added ' + n + word + ' about ' + areaLabel;
  const by = covers(entry.area);
  if (by === 'quick') return 'The quick check already covers ' + areaLabel + '.';
  if (by) return 'The questions added for ' + by + ' already cover ' + areaLabel + '.';
  return 'No question in this check is about ' + areaLabel + '; it stays on your body map.';
}

// opts.answers() gives the draft's answers (kept when a pain goes); opts.onAdapt() runs when the quick check's added
// questions change (body-score.mjs adaptQuick); opts.onChange(before, after) runs when the person rates, changes or
// clears an entry for where it hurts (the visit saves each change as an entry, B14), never on reset().
// questions: the questions to ask, an array the visit may change in place (B10: the person's own questions); after a
// change it calls relink(links) with the body map's links for them (question-overrides.mjs applyOverrides().map).
export function mountBody(doc, questions, opts = {}) {
  let panel = null, pending = null, pains = [], areaIds = [], quick = null, map = null, base = null, added = [], line = null;
  let settled;
  const ready = new Promise(resolve => { settled = resolve; });
  const label = id => map?.areas.find(a => a.id === id)?.label ?? id;
  function adapt(previousPains) {
    if (!quick) return;
    const before = added;
    added = adaptQuick(quick, questions, map, pains, opts.answers?.() ?? {}, before);
    const gone = previousPains.find(p => !pains.some(now => now.area === p.area && now.kind === p.kind));
    const entry = gone ?? pains.at(-1);
    if (line) {
      const fresh = added.filter(e => !before.some(b => b.q.id === e.q.id)).length;
      const dropped = before.filter(b => !added.some(e => e.q.id === b.q.id)).length;
      const links = q => map.questions[q.id] ?? [];
      const covers = area => quick.some(q => links(q).some(l => l.area === area)) ? 'quick' :
        label(added.find(e => links(e.q).some(l => l.area === area))?.area ?? '');
      setLine(adaptNote({ entry, gone, n: gone ? dropped : fresh }, entry && label(entry.area), covers));
    }
    opts.onAdapt?.();
  }
  // The line describes the last change only: it clears as soon as the next entry begins (R8-02).
  function setLine(text) { if (!line) return; line.textContent = text; line.hidden = !text; }
  const paper = doc.querySelector?.('.paper');
  const fetcher = doc.defaultView?.fetch;
  const api = {
    // saved: a saved check's entries for where it hurts, shown with its answers. base: with mine, the latest ratings
    // drawn under the draft's own (Review: where the person is now); the draft's rating of an area and kind wins.
    show(answers, text, mine, saved, base) {
      pending = [answers, text, mine, saved, base];
      panel?.update(answers, text, mine, mine ? pains : saved, base);
    },
    get map() { return map; },
    // The map as this site serves it, before the person's own links (B10); null until it has loaded.
    get baseMap() { return base; },
    // Resolves once the map has loaded, or failed to (then baseMap stays null).
    ready,
    // The person's questions changed (B10): use these links, and choose the quick check again from the questions now.
    relink(links) {
      if (!map) return;
      map.questions = links;
      quick = quickSet(questions, map, 8);
      added = added.filter(e => questions.includes(e.q));
      if (pending) panel?.update(pending[0], pending[1], pending[2], pending[2] ? pains : pending[3], pending[4]);
    },
    setPains(list) {
      const previous = pains;
      pains = list;
      opts.onChange?.(previous, list);
      adapt(previous);
      if (pending?.[2]) panel?.update(pending[0], pending[1], true, pains, pending[4]);
    },
    get areaIds() { return areaIds; },
    // The quick check's questions (body-score.mjs quickSet), or null until the map has loaded.
    get quick() { return quick; },
    // The questions the quick check added for where it hurts, [{ q, area }], and the label of the area that added one.
    get added() { return added; },
    reason(id) { const e = added.find(x => x.q.id === id); return e ? label(e.area) : undefined; },
    reset() { pains = []; added = []; setLine(''); panel?.reset(); },
    get pains() { return pains; },
  };
  if (!paper || !fetcher) { settled(); return api; }
  doc.getElementById('digital-me-body')?.remove();
  fetcher.call(doc.defaultView, new URL(BODY_MAP_URL), { credentials: 'omit' })
    .then(r => r.ok ? r.json() : Promise.reject(Error('body map'))).then(loaded => {
      map = loaded;
      base = Object.freeze({ ...loaded, questions: Object.freeze({ ...loaded.questions }) });
      areaIds = map.areas.map(a => a.id);
      quick = quickSet(questions, map, 8);
      panel = bodyPanel(doc, { questions, map, onPains: list => { const was = pains; pains = list; opts.onChange?.(was, list); adapt(was); },
        unified: !!doc.defaultView?.SVGSVGElement && opts.unified !== false, previousRating: opts.previousRating,
        previous: opts.previous, onQuestion: opts.onQuestion, onChoose: () => setLine(''),
        // T-18 point 4: the questionnaire's map is this check's; the dated values are on Digital Me.
        title: 'This check', onDated: opts.onDated });
      panel.root.querySelector('#pain-area')?.addEventListener('change', () => setLine(''));
      line = doc.createElement('p');
      line.className = 'note adapt-line';
      line.setAttribute('role', 'status');
      line.hidden = true;
      panel.root.querySelector('.pain-box')?.after(line);
      panel.root.open = doc.defaultView.matchMedia?.('(min-width: 64rem)').matches ?? true;
      paper.prepend(panel.root);
      paper.classList.add('with-body');
      if (pending) panel.update(pending[0], pending[1], pending[2], pending[2] ? pains : pending[3], pending[4]);
      settled();
      opts.onReady?.();
    }).catch(() => { settled(); /* The visit works without the body map. */ });
  return api;
}
