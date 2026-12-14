// Header keys and all cells retain their values. Notes describe the original columns.
import { getConfig } from './site-config.mjs';
// config.productName: a site's own name in these strings, read when the notes are made. A config handed in (the
// store's own, from createDriveStore({ config }) or createStore(config)) wins over the global one from configure().
const product = (config) => config?.productName || getConfig().productName || 'Health check';
const groups = ['Record', 'Sleep', 'Activity', 'Food and drink', 'Habits', 'Wellbeing'];
const colours = ['244455', '42589A', '006A60', '8B4D16', '724375', '126281'];
export function groupIndex(q) { return Math.max(0, groups.indexOf(q?.section)); }
const rgb = hex => Object.fromEntries(['red','green','blue'].map((k,i) => [k, parseInt(hex.slice(i*2,i*2+2),16)/255]));
export function formatting(sheetId, questions, config) {
  const PRODUCT = product(config);
  const notes = ['Row identifier. Keep unchanged.', 'Check identifier. Keep unchanged.',
    'Time saved in UTC.', 'Check label. Values starting with enc2: are encrypted. Open ' + PRODUCT + ' to read them.'];
  const requests = [{ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
    fields: 'gridProperties.frozenRowCount' } }];
  function size(dimension, startIndex, pixelSize) {
    requests.push({ updateDimensionProperties: { range: { sheetId, dimension, startIndex, endIndex: startIndex+1 },
      properties: { pixelSize }, fields: 'pixelSize' } });
  }
  size('ROWS', 0, 46);
  const headers = [...notes.map(() => null), ...questions].map((q, i) => {
    const group = groupIndex(q);
    size('COLUMNS', i, [105,122,225,205][i] ?? Math.max(148, q.id.length * 9 + 30));
    const range = { sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i+1 };
    requests.push({ repeatCell: { range, cell: { userEnteredFormat: {
      horizontalAlignment: i < 4 ? 'LEFT' : 'CENTER', verticalAlignment: 'MIDDLE',
      wrapStrategy: 'CLIP', backgroundColor: rgb(['F2F6F8','F2F4FE','EBF8F4','FFF7EA','FBF1FB','EBF7FC'][group]),
    } }, fields: 'userEnteredFormat(horizontalAlignment,verticalAlignment,wrapStrategy,backgroundColor)' } });
    return { note: notes[i] ?? (q.section + ' · ' + q.text + (q.unit ? ' (' + q.unit + ')' : '') +
      ' Values starting with enc2: are encrypted. Read them in ' + PRODUCT + '.'),
      userEnteredFormat: { backgroundColor: rgb(colours[group]), textFormat: { bold: true, foregroundColor: rgb('FFFFFF') },
        horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } };
  });
  requests.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: headers }],
    fields: 'note,userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)' } });
  return requests;
}
