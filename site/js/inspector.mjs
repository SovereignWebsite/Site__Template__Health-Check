// Read-only view of inspectStorage(). No storage or key access here. Only the caller can unlock rows.
import { isEncrypted } from './crypto.mjs';
import { download, toCSV, toJSON } from './results.mjs';

export function renderInspector(doc, snapshot, { questions, responses = [], live = false, events = [] }) {
  const { sheetId, tab, headers, rows, configFile, keyFile, hasKey } = snapshot;
  function el(tag, text, attrs = {}) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  const panel = el('section', undefined, { class: 'inspector', 'aria-label': 'Storage inspector' });
  panel.append(el('p', live ? 'Google Drive · Read only' : 'Rehearsal · In memory', { class: 'eyebrow' }),
    el('h2', 'Storage inspector'),
    el('p', live ? 'These are the stored cells at the time you opened this view. Inspecting them leaves your files unchanged.'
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
    if (linkable) sheet.append(el('a', 'Open in Google Sheets', {
      href: `https://docs.google.com/spreadsheets/d/${sheetId}/edit`, target: '_blank', rel: 'noopener noreferrer',
    }));
    sheet.append(el('p', `Tab “${tab}” · ${rows.length} saved ${rows.length === 1 ? 'row' : 'rows'}`), el('code', sheetId));
  } else sheet.append(el('span', 'No spreadsheet found.'));
  file(live ? 'Drive spreadsheet' : 'Simulated sheet', sheet);
  file('Sheet reference', el('code', configFile), el('p', sheetId === 'demo' ? 'The demo uses an in-memory table.'
    : sheetId ? 'Points to this spreadsheet.' : 'No spreadsheet linked.'));
  file('Wrapped key', el('code', keyFile), el('p', hasKey ? 'File present. Its contents stay hidden.' : 'File absent.'));
  panel.append(files, el('p', live
    ? 'The sheet reference and wrapped key belong in the hidden Drive app data folder. They have no direct Drive links.'
    : 'The file names show where the live app keeps its sheet reference and wrapped key in hidden Drive app data.', { class: 'hint' }));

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
      } else {
        cell.append(el('span', 'Clear', { class: 'inspect-clear' }), el('code', row[i]));
      }
      tr.append(column, cell);
      body.append(tr);
    });
    table.append(head, body);
    return table;
  }

  panel.append(el('h3', 'Stored cells'));
  if (rows.length) {
    panel.append(el('p', 'Each column appears below with its original value. Clear cells are readable in the sheet. Expand an encrypted cell to see the exact enc2 text.'));
    const label = el('label', 'Select a saved row');
    const select = el('select');
    rows.forEach((row, index) => {
      const date = row[headers.indexOf('saved_at')];
      select.append(el('option', `Row ${index + 2} · ${date} · ${row[headers.indexOf('label')]}`, { value: index }));
    });
    const detail = el('div');
    function show(index) {
      detail.replaceChildren(grid(rows[index], index), exportsFor(rows[index]));
    }
    select.addEventListener('change', () => show(Number(select.value)));
    label.append(select);
    panel.append(label, detail);
    // A new save appends one row to the sheet. Show that row first.
    select.value = String(rows.length - 1);
    show(rows.length - 1);
  } else panel.append(el('p', 'No saved rows to inspect yet.'));

  if (events.length) {
    const log = el('details'), list = el('ol');
    for (const event of events) list.append(el('li', event));
    log.append(el('summary', 'Activity in this tab'), list);
    panel.append(log);
  }
  return panel;
}
