// Read-only view of inspectStorage(). No storage or key access here. Only the caller can unlock rows.
import { groupIndex } from '../api/latest/sheet-format.mjs';
import { isEncrypted } from '../api/latest/crypto.mjs';
import { download, toCSV, toJSON, checkDate } from '../api/latest/results.mjs';

export function renderInspector(doc, snapshot, { questions, responses = [], live = false, events = [], selectedIndex = null }) {
  const { sheetId, tab, headers, rows, configFile, keyFile, hasKey } = snapshot;
  function el(tag, text, attrs = {}) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  const panel = el('section', undefined, { class: 'inspector', 'aria-label': 'Storage inspector' });
  panel.append(el('p', live ? 'Google Drive · Read only' : 'Rehearsal · In memory', { class: 'eyebrow' }),
    el('h2', 'Your spreadsheet'),
    el('p', live ? 'These are the cells as saved in your sheet when you opened this view. Inspecting them leaves your files unchanged.'
      : 'This page simulates the files in memory. Reloading clears them. Nothing here goes to Google.'));

  const files = el('dl', undefined, { class: 'inspect-files' });
  function file(name, ...children) {
    const value = el('dd');
    value.append(...children);
    files.append(el('dt', name), value);
  }
  const sheet = el('div');
  const linkable = live && typeof sheetId === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(sheetId) && sheetId !== 'demo';
  if (sheetId) {
    if (linkable) panel.append(el('a', 'Open in Google Sheets', {
      href: `https://docs.google.com/spreadsheets/d/${sheetId}/edit`, target: '_blank', rel: 'noopener noreferrer',
    }));
    sheet.append(el('p', `Tab “${tab}” · ${rows.length} saved ${rows.length === 1 ? 'row' : 'rows'}`), el('code', sheetId));
  } else sheet.append(el('span', 'No spreadsheet found.'));
  file(live ? 'Drive spreadsheet' : 'Simulated sheet', sheet);
  file('Sheet reference', el('code', configFile), el('p', sheetId === 'demo' ? 'The demo uses an in-memory table.'
    : sheetId ? 'Points to this spreadsheet.' : 'No spreadsheet linked.'));
  file('Key file', el('code', keyFile), el('p', hasKey ? 'File present. Its contents stay hidden.' : 'File absent.'));
  const fileInfo = el('details');
  fileInfo.append(el('summary','File details'), files, el('p', live
    ? 'The sheet reference and the key belong in the hidden Drive app data folder. They have no direct Drive links.'
    : 'The file names show where the live app keeps its sheet reference and key in hidden Drive app data.', { class: 'hint' }));

  function exportsFor(row) {
    const box = el('div', undefined, { class: 'inspect-exports' });
    box.append(el('h3', 'Local copies'));
    const at = name => row[headers.indexOf(name)];
    const item = responses.find(r => r.id === at('response_id') && r.savedAt === at('saved_at') && r.label === at('label'));
    if (!item?.answers || item.locked?.length || questions.some(q =>
      !Object.hasOwn(item.answers, q.id) || item.answers[q.id] == null || isEncrypted(item.answers[q.id]))) {
      box.append(el('p', 'Open and unlock this response in history to preview or download a readable copy.'));
      return box;
    }
    box.append(el('p', 'These previews use your unlocked answers for the selected row. Downloads contain readable answers. Keep them private. Nothing is uploaded.', { class: 'inspect-warning' }));
    for (const [format, convert, mime] of [['JSON', toJSON, 'application/json'], ['CSV', toCSV, 'text/csv;charset=utf-8']]) {
      const details = el('details');
      const copy = convert(questions, [item]);
      const button = el('button', 'Download ' + format, { type: 'button', class: 'secondary' });
      button.addEventListener('click', () => download(doc, 'health-check.' + format.toLowerCase(), copy, mime));
      details.append(el('summary', 'Preview ' + format), el('pre', copy, {
        tabindex: '0', role: 'region', 'aria-label': 'Local ' + format + ' preview',
      }), button);
      box.append(details);
    }
    return box;
  }

  // Transpose the selected row so the entire column name and value fit a narrow screen.
  function grid(row, index) {
    const table = el('table');
    const count = row.filter(isEncrypted).length;
    table.append(el('caption', `Row ${index + 2} · ${count} encrypted · ${row.length - count} clear`));
    const head = el('thead'), titles = el('tr'), body = el('tbody');
    for (const name of ['Column', 'Stored value']) titles.append(el('th', name, { scope: 'col' }));
    head.append(titles);
    headers.forEach((name, i) => {
      const tr = el('tr'), cell = el('td');
      const column = el('th', undefined, { scope: 'row' });
      column.append(el('code', name));
      if (isEncrypted(row[i])) {
        const details = el('details');
        details.append(el('summary', 'Encrypted · Show ciphertext'), el('code', row[i]));
        cell.append(details);
      } else if (name === 'saved_at') {
        // R5-07: the date as the rest of the site writes it, with the stored value kept below it.
        cell.append(el('span', 'Clear', { class: 'inspect-clear' }), el('span', checkDate(row[i]), { class: 'inspect-when' }),
          el('code', row[i], { class: 'inspect-raw' }));
      } else {
        cell.append(el('span', 'Clear', { class: 'inspect-clear' }), el('code', row[i]));
      }
      tr.append(column, cell);
      body.append(tr);
    });
    table.append(head, body);
    return table;
  }

  const book = el('div', undefined, { class: 'book' });
  const modes = el('div', undefined, { class: 'modes', role: 'group', 'aria-label': 'Data view' });
  const view = el('div');
  // R6-02: the view buttons stay in the document when the view changes (only the stage below them is redrawn),
  // so a button pressed from the keyboard keeps focus and the next Tab goes on from it.
  const stage = el('div');
  book.append(modes, stage);
  function tabular(compare,raw) {
    const area = el('div', undefined, { class: 'scroll-grid', tabindex: '0', role: 'region',
      'aria-label': compare ? 'Compare checks by question' : 'Stored spreadsheet' });
    const table = el('table', undefined, { class: 'data-grid' });
    const head = el('thead'), body = el('tbody');
    const cell = (tr, text, scope, cls = '') => tr.append(el(scope ? 'th' : 'td', text, scope ? {scope,class:cls} : {class:cls}));
    const tr = el('tr');
    const letter = i => String.fromCharCode(65+i);
    // R5-07: "13 Dec 2026, 06:14" (checkDate) as everywhere else, not "13/12/2026"; the cell's note keeps the stored value.
    const date = row => checkDate(row[headers.indexOf('saved_at')]);
    const group = id => 'group-' + groupIndex(questions.find(q => q.id === id));

    const byId = new Map(responses.map(r => [r.id,r]));
    const answers = rows.map(row => {
      const r = byId.get(row[headers.indexOf('response_id')]);
      if (r && r.savedAt === row[headers.indexOf('saved_at')] && r.label === row[headers.indexOf('label')] && !r.locked?.length) return r.answers;
      return null;
    });
    if (compare) {
      cell(tr, 'Question', 'col');
      // R5-02: a column names its check as History and Digital Me do ("Check 2", then "13 Dec 2026, 09:30" on a
      // second line); a row this tab has not opened keeps its sheet row number, as Row details does.
      rows.forEach((row,i) => {
        const k = responses.findIndex(r => r.id === row[headers.indexOf('response_id')]);
        const when = checkDate(row[headers.indexOf('saved_at')]);
        cell(tr, k >= 0 ? 'Check ' + (k + 1) + '\n' + when : when + '\nrow ' + (i + 2), 'col', 'check');
      });
      questions.forEach(q => {
        const i = headers.indexOf(q.id);
        if (i < 0) return;
        const line = el('tr');
        cell(line, q.text, 'row', group(q.id));
        rows.forEach((r,j) => {
          const v = answers[j]?.[q.id] ?? r[i];
          cell(line, isEncrypted(v) ? 'Locked' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
        });
        body.append(line);
      });
    } else {
      const letters = el('tr');
      cell(letters, '#', 'col');
      cell(tr, '1', 'row');
      const visible = id => raw || !['_row','response_id','label'].includes(id);
      headers.forEach((id,i) => {
        if (!visible(id)) return;
        cell(letters,letter(i),'col');
        const title = id === 'saved_at' ? 'Saved' : id[0].toUpperCase() + id.slice(1).replaceAll('_',' ');
        cell(tr,raw ? id : title,'col',group(id));
      });
      head.append(letters);
      const input = el('output',raw ? 'Select a cell to see its exact stored value.' : 'Select a cell to see the question. Scroll across to see more columns.', { class:'formula' });
      rows.forEach((row,j) => {
        const line = el('tr');
        cell(line, String(j+2), 'row');
        row.forEach((v,i) => {
          const name = headers[i];
          if (!visible(name)) return;
          const td = el('td'), addr = letter(i)+(j+2);
          const value = raw ? v : name === 'saved_at' ? date(row) : answers[j]?.[name] ?? v;
          const label = isEncrypted(value) ? (raw ? 'Encrypted' : 'Locked') :
            typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);
          const button = el('button',label,{type:'button', 'aria-label':addr+' '+headers[i]+' '+label});
          button.addEventListener('click', () => {
            const q = questions.find(q => q.id === name);
            input.textContent = addr + ' · ' + (raw ? name : q?.text ?? name) + '   ' + (raw ? v : label) +
              (!raw && name === 'saved_at' ? ' · stored as ' + v : '');
          });
          td.append(button);
          line.append(td);
        });
        body.append(line);
      });
      stage.append(input);
    }
    head.append(tr);
    table.append(head,body);
    area.append(table);
    return area;
  }
  if (rows.length) {
    const label = el('label', 'Select a saved row');
    const select = el('select');
    rows.forEach((row,index) => select.append(el('option',
      'Row ' + (index+2) + ' · ' + checkDate(row[headers.indexOf('saved_at')]) + ' · ' + row[headers.indexOf('label')], {value:index})));
    label.append(select);
    select.value = String(selectedIndex ?? rows.length-1);
    const detail = el('div');
    const update = () => {
      const n = Number(select.value);
      detail.replaceChildren(grid(rows[n],n),exportsFor(rows[n]));
    };
    select.addEventListener('change',update);
    const tabs = ['Spreadsheet','Compare','As saved','Row details'].map((name,i) => {
      const button = el('button',name,{type:'button'});
      button.addEventListener('click',()=>show(i));
      return button;
    });
    function show(i) {
      tabs.forEach((b,j) => b.setAttribute('aria-pressed',String(i === j)));
      stage.replaceChildren();
      if (i === 3) {
        update();
        view.replaceChildren(label,detail);
      } else {
        const caption = i === 1 ? 'Checks side by side. Unlocked answers appear here only.' :
          rows.length + ' saved · ' + headers.length + ' columns · ' + rows.at(-1).filter(isEncrypted).length + ' encrypted in the latest row';
        view.replaceChildren(el('p', caption, {class:'hint'}),tabular(i === 1,i === 2));
      }
      stage.append(view);
    }
    modes.append(...tabs);
    panel.append(book);
    show(selectedIndex === null ? 0 : 3);
  } else panel.append(el('p', 'No saved rows to inspect yet.'));
  panel.append(fileInfo);
  if (events.length) {
    const log = el('details'), list = el('ol');
    for (const event of events) list.append(el('li', event));
    log.append(el('summary', 'Activity in this tab'), list);
    panel.append(log);
  }
  return panel;
}
