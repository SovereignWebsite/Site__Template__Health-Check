// "Your questions" in My data (plan item B10, decided by the owner: "customisable questions"). The person hides or
// shows a template question, changes its wording, range or body areas, and adds questions of their own. Each change is
// checked and applied at once, then saved after a short pause (question-overrides.mjs), with the same small save status
// as the change log: to the app data folder in their Google Drive, or, in the rehearsal and the examples, in this tab.
// The template's questions stay the default: Restore puts one back as the template has it.
import { sections, rangeHint, overridesWords, ADDED_SECTION, MAX_ADDED, MAX_TEXT } from './api.mjs';

const KIND_WORDS = { number: 'A number', scale: 'A rating', choice: 'A choice', text: 'Your own words (a note)' };
const describe = q => q.type === 'number' ? rangeHint(q) : q.type === 'scale' ? 'Rating ' + q.min + ' to ' + q.max :
  q.type === 'choice' ? q.options.map(o => o.label).join(' · ') : q.type === 'text' ? 'Your own words, up to ' + (q.maxLength ?? 500) + ' characters' : 'Yes or no';
// A sentence from a question's wording: no full stop after its own question mark.
const said = t => /[.?!]$/.test(t) ? t : t + '.';
const numberOf = el => el.value.trim() === '' ? undefined : Number(el.value);

// own: the createQuestionOverrides controller; template: the template's questions; areas: the body map's areas (or []);
// links(id): a question's body areas now; saving: a save status element; alert(text): show a message; live: Google mode.
// onChange(): after each change (the page may redraw what depends on the questions).
export function questionsPanel(doc, h, { own, template, areas = [], links = () => [], saving = null, alert = () => {}, live = false, onChange = () => {}, heading = true }) {
  let editing = null; // the id whose editor is open, or 'add'
  let counter = 0;
  const uid = name => 'yq-' + name + '-' + (++counter);
  const root = h('section', { class: 'your-questions', 'aria-label': 'Your questions' });
  const field = (label, control, hint) => {
    const id = control.id || (control.id = uid('f'));
    return h('div', { class: 'yq-field' }, h('label', { for: id }, label), hint && h('span', { class: 'hint' }, hint), control);
  };
  const input = (type, props = {}) => h('input', { type, autocomplete: 'off', ...props });
  // replaceChildren() takes no false or null (it would write the word): keep only nodes and text.
  const fill = (el, ...items) => el.replaceChildren(...items.flat().filter(v => v !== null && v !== undefined && v !== false && v !== ''));
  const button = (label, fn, cls = 'quiet', aria) => h('button', { type: 'button', class: cls, 'aria-label': aria || null, onclick: fn }, label);

  // Try a change; a refusal (a range that does not fit, too long a text) is shown and nothing changes.
  function attempt(fn, done) {
    try { fn(); }
    catch (err) { alert(err?.message || 'That change could not be made.'); return false; }
    if (done) alert(done);
    onChange();
    paint();
    return true;
  }

  // The body areas of a question: rows of area, weight and direction, with Remove and Add an area.
  function areasEditor(rows) {
    const list = h('div', { class: 'yq-areas' });
    let current = rows.map(r => ({ ...r }));
    const label = id => areas.find(a => a.id === id)?.label ?? id;
    function draw() {
      fill(list,
        current.length ? null : h('p', { class: 'hint' }, 'No body areas: the answer does not colour the body map.'),
        ...current.map((row, i) => {
          const area = h('select', { id: uid('area'), onchange: e => { row.area = e.target.value; } },
            areas.map(a => h('option', { value: a.id, selected: a.id === row.area }, a.label)));
          const weight = input('number', { id: uid('weight'), min: 0, max: 1, step: 0.1, value: row.weight,
            onchange: e => { row.weight = Number(e.target.value); } });
          const better = h('select', { id: uid('better'), onchange: e => { row.better = e.target.value; } },
            h('option', { value: 'high', selected: row.better === 'high' }, 'Higher answers are better'),
            h('option', { value: 'low', selected: row.better === 'low' }, 'Lower answers are better'));
          area.value = row.area;
          better.value = row.better;
          return h('fieldset', { class: 'yq-area' }, h('legend', {}, 'Body area ' + (i + 1) + ' · ' + label(row.area)),
            field('Area', area), field('Weight, 0 to 1', weight), field('Direction', better),
            button('Remove this area', () => { current.splice(i, 1); draw(); }, 'quiet', 'Remove body area ' + (i + 1)));
        }),
        areas.length && current.length < 12 ? button('Add a body area', () => {
          const free = areas.find(a => !current.some(r => r.area === a.id));
          if (free) current.push({ area: free.id, weight: 1, better: 'high' });
          draw();
        }, 'secondary') : null);
    }
    draw();
    return { root: h('div', { class: 'yq-areas-box' }, h('p', { class: 'yq-sub' }, 'Body areas this answer colours on your map'), list),
      value: () => current.map(r => ({ area: r.area, weight: r.weight, better: r.better })) };
  }

  // The editor of a template question: wording, then range (narrowed only) and unit, then body areas.
  function templateEditor(q) {
    const base = template.find(t => t.id === q.id);
    const text = input('text', { id: uid('text'), value: q.text, maxlength: MAX_TEXT });
    const ranged = q.type === 'number' || q.type === 'scale';
    const min = ranged && input('number', { id: uid('min'), value: q.min, min: base.min, max: base.max, step: base.step });
    const max = ranged && input('number', { id: uid('max'), value: q.max, min: base.min, max: base.max, step: base.step });
    const step = q.type === 'number' && input('number', { id: uid('step'), value: q.step, min: base.step, step: base.step });
    const unit = q.type === 'number' && input('text', { id: uid('unit'), value: q.unit, maxlength: 30 });
    const linked = areasEditor(links(q.id));
    return h('div', { class: 'yq-editor', role: 'group', 'aria-label': 'Change: ' + q.text },
      field('Wording', text),
      ranged && h('p', { class: 'hint' }, 'The range can be narrowed, from ' + base.min + ' to ' + base.max + ' at most: answers to this question also go into your full checks, whose columns stay as the template has them. For a wider range, add a question of your own.'),
      ranged && h('div', { class: 'yq-row' }, field('Lowest', min), field('Highest', max), step && field('Step', step)),
      unit && field('Unit', unit),
      linked.root,
      h('div', { class: 'actions' },
        button('Save change', () => {
          const fields = { text: text.value, areas: linked.value() };
          if (ranged) { fields.min = numberOf(min); fields.max = numberOf(max); }
          if (step) fields.step = numberOf(step);
          if (unit) fields.unit = unit.value;
          for (const k of ['min', 'max', 'step']) if (k in fields && fields[k] === undefined) delete fields[k];
          if (attempt(() => own.change(q.id, fields), 'Changed: ' + text.value.trim())) editing = null, paint();
        }, 'primary'),
        button('Cancel', () => { editing = null; paint(); }, 'secondary')));
  }

  // The form for a question of your own (new, or one to change): wording, kind, range or options, body areas.
  function ownEditor(q) {
    const type = q?.type ?? 'number';
    const text = input('text', { id: uid('text'), value: q?.text ?? '', maxlength: MAX_TEXT });
    const kind = h('select', { id: uid('kind'), disabled: Boolean(q) },
      ['number', 'scale', 'choice', 'text'].map(t => h('option', { value: t, selected: t === type }, KIND_WORDS[t])));
    const slot = h('div', {});
    let read = () => ({});
    function kindFields(t) {
      if (t === 'number') {
        const min = input('number', { id: uid('min'), value: q?.min ?? 0, step: 'any' });
        const max = input('number', { id: uid('max'), value: q?.max ?? 10, step: 'any' });
        const step = input('number', { id: uid('step'), value: q?.step ?? 1, step: 'any', min: 0.001 });
        const unit = input('text', { id: uid('unit'), value: q?.unit ?? '', maxlength: 30 });
        slot.replaceChildren(h('div', { class: 'yq-row' }, field('Lowest', min), field('Highest', max), field('Step', step)), field('Unit (optional)', unit, 'For example: flights of stairs, minutes'));
        read = () => ({ min: numberOf(min), max: numberOf(max), step: numberOf(step), unit: unit.value });
      } else if (t === 'scale') {
        const from = h('select', { id: uid('from') }, [0, 1].map(v => h('option', { value: v, selected: (q?.min ?? 0) === v }, String(v))));
        const to = h('select', { id: uid('to') }, [3, 4, 5, 6, 7, 8, 9, 10].map(v => h('option', { value: v, selected: (q?.max ?? 10) === v }, String(v))));
        const low = input('text', { id: uid('low'), value: q?.labels?.min ?? '', maxlength: 40 });
        const high = input('text', { id: uid('high'), value: q?.labels?.max ?? '', maxlength: 40 });
        from.value = String(q?.min ?? 0);
        to.value = String(q?.max ?? 10);
        slot.replaceChildren(h('div', { class: 'yq-row' }, field('From', from), field('To', to)),
          h('div', { class: 'yq-row' }, field('Word for the lowest (optional)', low), field('Word for the highest (optional)', high)));
        read = () => ({ min: Number(from.value), max: Number(to.value), ...(low.value.trim() || high.value.trim() ? { labels: { min: low.value, max: high.value } } : {}) });
      } else if (t === 'text') {
        // A note (v0.8): the most characters (1 to 500) and an optional example shown in the empty field. No body areas.
        const most = input('number', { id: uid('most'), value: q?.maxLength ?? 500, min: 1, max: 500, step: 1 });
        const example = input('text', { id: uid('example'), value: q?.placeholder ?? '', maxlength: 120 });
        slot.replaceChildren(field('Most characters (1 to 500)', most), field('Example words in the empty field (optional)', example),
          h('p', { class: 'hint' }, 'A note is kept encrypted, is never part of your body map, and is shared only when you tick it.'));
        read = () => ({ maxLength: numberOf(most), ...(example.value.trim() ? { placeholder: example.value } : {}) });
      } else {
        const options = h('textarea', { id: uid('options'), rows: 4 }, (q?.options ?? []).map(o => o.label).join('\n'));
        slot.replaceChildren(field('Options, one a line (2 to 8), best first', options, 'The first option counts as the best on your body map, the last as the least good.'));
        read = () => {
          const labels = options.value.split('\n').map(s => s.trim()).filter(Boolean);
          const kept = q?.options ?? [];
          const used = new Set();
          return { options: labels.map((label, i) => {
            const same = kept.find(o => o.label === label && !used.has(o.value));
            let value = same?.value ?? (label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'option');
            while (used.has(value)) value = value.slice(0, 36) + '_' + (i + 1);
            used.add(value);
            return { value, label };
          }) };
        };
      }
    }
    kind.value = type;
    kind.addEventListener('change', () => kindFields(kind.value));
    kindFields(type);
    const linked = areasEditor(q ? links(q.id) : []);
    const done = () => {
      const question = { text: text.value, type: kind.value, ...read() };
      for (const k of Object.keys(question)) if (question[k] === undefined) delete question[k];
      const areasNow = kind.value === 'text' ? [] : linked.value(); // a note has no body areas
      if (areasNow.length) question.areas = areasNow;
      if (q) return attempt(() => own.update(q.id, question), 'Changed: ' + text.value.trim());
      return attempt(() => own.add(question), 'Added: ' + said(text.value.trim()) + ' It is asked in Review from now on.');
    };
    return h('div', { class: 'yq-editor', role: 'group', 'aria-label': q ? 'Change: ' + q.text : 'Add a question' },
      field('Wording', text, 'At most ' + MAX_TEXT + ' characters. Keep health details you would not want on a screen out of it.'),
      field('Kind of answer', kind, q ? 'A question keeps its kind.' : null),
      slot, linked.root,
      h('div', { class: 'actions' },
        button(q ? 'Save change' : 'Add question', () => { if (done()) { editing = null; paint(); } }, 'primary'),
        button('Cancel', () => { editing = null; paint(); }, 'secondary')));
  }

  function row(q) {
    const open = editing === q.id;
    const marks = [q.hidden && 'Hidden', q.changed && 'Changed'].filter(Boolean).join(' · ');
    const toggle = q.hidden ?
      button('Show', () => attempt(() => own.show(q.id), 'Shown again: ' + q.text), 'quiet', 'Show: ' + q.text) :
      button('Hide', () => attempt(() => own.hide(q.id), 'Hidden: ' + said(q.text) + ' Its answers so far are kept.'), 'quiet', 'Hide: ' + q.text);
    return h('li', { class: 'yq-item' + (q.hidden ? ' is-hidden' : ''), 'data-question': q.id },
      h('div', { class: 'yq-text' }, h('span', {}, q.text), h('span', { class: 'hint' }, describe(q) + (marks ? ' · ' + marks : ''))),
      h('div', { class: 'yq-buttons' }, toggle,
        h('button', { type: 'button', class: 'quiet', 'aria-expanded': String(open), 'aria-label': (open ? 'Close: ' : 'Change: ') + q.text,
          onclick: () => { editing = open ? null : q.id; paint(); } }, open ? 'Close' : 'Change'),
        q.changed && button('Restore', () => attempt(() => own.restore(q.id), 'Back to the template\'s wording and range: ' + (template.find(t => t.id === q.id)?.text ?? q.id)), 'quiet', 'Restore the template\'s version: ' + q.text)),
      open && (q.added ? ownEditor(q) : templateEditor(q)));
  }

  function paint() {
    const eff = own.effective();
    const mine = eff.all.filter(q => q.added);
    const groups = sections(eff.all.filter(q => !q.added));
    const sub = heading ? 'h4' : 'h3'; // the group headings follow the page's own (heading-order)
    const where = live ? 'in the app data folder of your Google Drive, which only this site can read' : 'in this tab only (rehearsal: nothing goes to Drive, and a reload clears them)';
    fill(root,
      heading && h('h3', {}, 'Your questions'),
      h('p', {}, 'Hide a question you do not want to be asked, change its wording, range or body areas, or add questions of your own. Each change is kept at once, ' + where + '. The template\'s questions stay the default: Restore puts one back as it was.'),
      h('p', { class: 'hint' }, overridesWords(own.document) + ' Hiding never deletes: the answers you gave stay in your checks and your change log. Answers to your own questions are kept as entries in your change log, not in the checks spreadsheet, whose columns stay as the template has them.'),
      saving,
      own.unreadable && h('div', { class: 'warning' },
        h('p', {}, 'Your saved questions could not be read by this version, so the template\'s questions are in use and nothing has been written over your file.'),
        button('Start again from the template', () => attempt(() => own.startOver(), 'Started again from the template\'s questions.'), 'danger')),
      ...groups.map(g => h('div', { class: 'yq-group' }, h(sub, {}, g.name), h('ul', { class: 'yq-list' }, g.questions.map(row)))),
      h('div', { class: 'yq-group' }, h(sub, {}, ADDED_SECTION),
        mine.length ? h('ul', { class: 'yq-list' }, mine.map(row)) : h('p', { class: 'hint' }, 'None yet.'),
        editing === 'add' ? ownEditor(null) :
          mine.length < MAX_ADDED ? h('div', { class: 'actions' }, button('Add a question', () => { editing = 'add'; paint(); }, 'secondary')) :
            h('p', { class: 'hint' }, 'You have ' + MAX_ADDED + ' questions of your own, the most there can be. Change or hide one you no longer use.')),
      h('p', { class: 'hint' }, 'These questions are for your own reflection. The template does not use them to assess your health, and they are not medical advice.'));
  }
  paint();
  const stop = own.onChange(() => { if (root.isConnected === false) { stop(); return; } if (!editing) paint(); });
  return root;
}
